#!/usr/bin/env python3
"""Виртуальные PCS1 и BMS1 для проверки EMS-шлюза (только стандартная библиотека Python 3.8).

Порт 5021 — PCS (unit 1, holding-регистры, fc3/fc6/fc16)
Порт 5023 — BMS-A (unit 33, input-регистры, fc4)
Понимает Modbus TCP и Modbus RTU поверх TCP (определяет по кадру).
Карта регистров — из Yc.cfg шлюза (устройства 1 и 21).

Модель: PCS включается/выключается регистром 657, мощность задаётся регистром 3415 (0.1 кВт, + разряд / - заряд).
Если PCS включён, а уставка 0 — работает демо-профиль (заряд от «солнца»), чтобы было видно движение.
SOC меняется в TIME_SCALE раз быстрее реального, чтобы изменения были заметны за минуты.
Состояние: /tmp/modsim.json, журнал записей: /tmp/modsim.log
"""
import json
import os
import socketserver
import struct
import threading
import time

TIME_SCALE = 30          # ускорение изменения SOC
CAPACITY_KWH = 184.0     # ≈ 245 А·ч × 750 В
DEMO_CHARGE_KW = -40.0   # демо-профиль при уставке 0: заряд 40 кВт
FAULT_FILE = "/tmp/modsim_fault"

lock = threading.Lock()
state = {
    "pcs_on": 0, "fault": 0, "setpoint_kw": 0.0, "power_kw": 0.0,
    "soc": 62.0, "temp": 27.0, "volt": 748.0, "current": 0.0,
    "writes": 0, "reads": 0, "clients": 0, "started": time.time(),
}
pcs_regs = {}   # holding-регистры PCS (что записал шлюз)
log = open("/tmp/modsim.log", "a", buffering=1)


def u16(v):
    return int(round(v)) & 0xFFFF


def s16(raw):
    return raw - 0x10000 if raw & 0x8000 else raw


def pcs_read(addr):
    with lock:
        if addr == 657:
            return state["pcs_on"]
        if addr == 3415:
            return u16(state["setpoint_kw"] * 10)
        if addr == 24633:
            return u16(state["power_kw"] * 10)
        if addr == 24668:   # состояние PCS (скрипт PCS_Ctrl): 0 стоп, 1..4 работа, 5 авария
            return 5 if state["fault"] else (3 if state["pcs_on"] else 0)
        return pcs_regs.get(addr, 0)


def bms_read(addr):
    with lock:
        soc, v, i, t = state["soc"], state["volt"], state["current"], state["temp"]
    cell = 3.0 + 0.004 * soc  # 3.00…3.40 В
    table = {
        4097: v * 10,                    # BATT电压 ×0.1
        4100: (i + 3000) * 10,           # 母线电流 ×0.1 −3000
        4101: soc * 100,                 # SOC ×0.01
        4103: 245 * 100,                 # 满充容量 ×0.01
        4104: 245 * soc,                 # 剩余容量 ×0.01 (=245·soc/100·100)
        4110: (t + 50) * 10,             # 环境温度 ×0.1 −50
        4117: (cell + 0.012) * 1000,     # 最高单体 ×0.001
        4120: (cell - 0.009) * 1000,     # 最低单体 ×0.001
    }
    return u16(table.get(addr, 0))


def pcs_write(addr, val):
    with lock:
        pcs_regs[addr] = val
        state["writes"] += 1
        if addr == 657:
            state["pcs_on"] = 1 if (val and not state["fault"]) else 0
        elif addr == 5120 and val == 32768:   # сброс аварии
            state["fault"] = 0
            try:
                os.remove(FAULT_FILE)
            except OSError:
                pass
        elif addr == 3415:
            state["setpoint_kw"] = s16(val) / 10.0
    log.write("%s write PCS reg %d = %d\n" % (time.strftime("%H:%M:%S"), addr, val))


def physics():
    last = time.time()
    while True:
        time.sleep(1)
        now = time.time()
        dt = now - last
        last = now
        with lock:
            if os.path.exists(FAULT_FILE) and not state["fault"]:   # авария по команде: touch /tmp/modsim_fault
                state["fault"] = 1
                state["pcs_on"] = 0
                log.write("%s PCS FAULT injected\n" % time.strftime("%H:%M:%S"))
            if state["pcs_on"]:
                target = state["setpoint_kw"] if abs(state["setpoint_kw"]) > 0.05 else DEMO_CHARGE_KW
                if state["soc"] >= 99.5 and target < 0:
                    target = 0.0
                if state["soc"] <= 5 and target > 0:
                    target = 0.0
            else:
                target = 0.0
            # плавный выход на мощность
            state["power_kw"] += (target - state["power_kw"]) * min(1.0, dt / 3.0)
            p = state["power_kw"]
            state["soc"] = max(0.0, min(100.0, state["soc"] - p * dt * TIME_SCALE / 3600.0 / CAPACITY_KWH * 100))
            state["volt"] = 700 + 0.9 * state["soc"] - p * 0.05
            state["current"] = p * 1000 / state["volt"]
            state["temp"] += ((26 + abs(p) / 6) - state["temp"]) * min(1.0, dt / 60.0)
            snap = dict(state)
        snap["uptime_s"] = int(now - snap.pop("started"))
        with open("/tmp/modsim.json.tmp", "w") as f:
            json.dump(snap, f)
        os.replace("/tmp/modsim.json.tmp", "/tmp/modsim.json")


def crc16(data):
    crc = 0xFFFF
    for b in data:
        crc ^= b
        for _ in range(8):
            crc = (crc >> 1) ^ 0xA001 if crc & 1 else crc >> 1
    return crc


def handle_pdu(kind, unit, pdu):
    """kind: 'pcs' | 'bms'. Возвращает PDU ответа."""
    fc = pdu[0]
    try:
        if fc in (3, 4):
            addr, cnt = struct.unpack(">HH", pdu[1:5])
            if not 1 <= cnt <= 125:
                return bytes([fc | 0x80, 3])
            rd = pcs_read if kind == "pcs" else bms_read
            vals = [rd(addr + k) for k in range(cnt)]
            with lock:
                state["reads"] += 1
            return bytes([fc, cnt * 2]) + struct.pack(">%dH" % cnt, *vals)
        if fc == 6 and kind == "pcs":
            addr, val = struct.unpack(">HH", pdu[1:5])
            pcs_write(addr, val)
            return pdu[:5]
        if fc == 16 and kind == "pcs":
            addr, cnt, nb = struct.unpack(">HHB", pdu[1:6])
            vals = struct.unpack(">%dH" % cnt, pdu[6:6 + nb])
            for k, v in enumerate(vals):
                pcs_write(addr + k, v)
            return pdu[:5]
    except struct.error:
        return bytes([fc | 0x80, 3])
    return bytes([fc | 0x80, 1])


def make_handler(kind, unit_ok):
    class H(socketserver.BaseRequestHandler):
        def handle(self):
            with lock:
                state["clients"] += 1
            log.write("%s %s client connected %s\n" % (time.strftime("%H:%M:%S"), kind, self.client_address))
            buf = b""
            sock = self.request
            sock.settimeout(120)
            try:
                while True:
                    chunk = sock.recv(512)
                    if not chunk:
                        break
                    buf += chunk
                    while len(buf) >= 8:
                        # Modbus TCP?
                        if buf[2:4] == b"\x00\x00":
                            ln = struct.unpack(">H", buf[4:6])[0]
                            if len(buf) < 6 + ln:
                                break
                            tid = buf[0:2]
                            unit = buf[6]
                            pdu = buf[7:6 + ln]
                            buf = buf[6 + ln:]
                            if unit_ok(unit):
                                r = handle_pdu(kind, unit, pdu)
                                sock.sendall(tid + b"\x00\x00" + struct.pack(">H", len(r) + 1) + bytes([unit]) + r)
                            continue
                        # Modbus RTU поверх TCP
                        unit, fc = buf[0], buf[1]
                        if fc == 16:
                            if len(buf) < 7 or len(buf) < 9 + buf[6]:
                                break
                            n = 9 + buf[6]
                        else:
                            n = 8
                        frame, buf = buf[:n], buf[n:]
                        if crc16(frame[:-2]) != struct.unpack("<H", frame[-2:])[0]:
                            buf = b""
                            break
                        if unit_ok(unit):
                            r = bytes([unit]) + handle_pdu(kind, unit, frame[1:-2])
                            sock.sendall(r + struct.pack("<H", crc16(r)))
            except OSError:
                pass
            finally:
                with lock:
                    state["clients"] -= 1
    return H


class Server(socketserver.ThreadingTCPServer):
    allow_reuse_address = True
    daemon_threads = True


if __name__ == "__main__":
    threading.Thread(target=physics, daemon=True).start()
    servers = [
        Server(("127.0.0.1", 5021), make_handler("pcs", lambda u: u in (0, 1))),
        Server(("127.0.0.1", 5023), make_handler("bms", lambda u: u in (0, 33))),
    ]
    for s in servers:
        threading.Thread(target=s.serve_forever, daemon=True).start()
    log.write("%s modsim started\n" % time.strftime("%H:%M:%S"))
    while True:
        time.sleep(3600)
