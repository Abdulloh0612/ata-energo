package emsgw

import (
	"context"
	"net/http"
	"net/http/httptest"
	"testing"
)

// Ответы записаны с реального шлюза EMU (v2.6.1), идентификаторы обезличены.
func fakeGateway(t *testing.T) *httptest.Server {
	return httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_ = r.ParseForm()
		switch r.URL.Path {
		case "/play/getVersion":
			_, _ = w.Write([]byte("v2.6.1"))
		case "/play/getCpu":
			_, _ = w.Write([]byte(`{"success":"true","errString":null,"list":null,"resultObject":{"MemUsed":"1278 Mb","TXkB":"80 Mb","MemFree":"655 Mb","cpuOccupy":"9.0 %","diskPercentage":"17 %","MemTotal":"1933 Mb","RXkB":"2 Mb","cpuTemp":"51.00 °C"}}`))
		case "/play/getDeviceNet":
			_, _ = w.Write([]byte(`{"success":"true","resultObject":{"deviceName":"DLSOFT-DPU","projectName":"","versionStr":"v2.6.1","deviceType":"emu2000n4p4\u0000netnam","netNum":1}}`))
		case "/file/downloadFile":
			if r.Form.Get("tableName") != "Project.cfg" {
				http.NotFound(w, r)
				return
			}
			_, _ = w.Write([]byte("--DATAFMT:工程名,唯一标识码,脚本执行周期(毫秒)\nBCT-CI-175KWH_V1.0,0000demo0001,1000\n"))
		case "/play/getProcessNo":
			_, _ = w.Write([]byte(`["进程","Fert","ConfigServer","java","Modbus"]`))
		case "/play/getProcessInfo":
			_, _ = w.Write([]byte("!23779 root      20   0  230140  57012  56748 S   1.5   2.8   0:27.06 Fert!12949 root      20   0  129860   1940   1656 S   0.0   0.1   1:10.95 ConfigSer+ ! 4680 root      20   0  402044  93020   9444 S   3.0   4.5   1:01.87 java"))
		case "/hisgoose/getHisGooseType":
			_, _ = w.Write([]byte(`{"success":"true","list1":[{"id":2003,"desc":"遥调执行"}]}`))
		case "/hisgoose/getHisGooseOneDay":
			if r.Form.Get("limitStr") != "0|500" || r.Form.Get("beginTime") != "2026-11-23 00:00:00.000" {
				t.Errorf("unexpected alarm query %v", r.Form)
			}
			_, _ = w.Write([]byte(`{"success":"true","list":[{"data":22.0,"objectname":"分","type":2003,"groupname":"System_Get","content":"遥调: System_Get 分 执行 22.00","ts":84120095},{"data":0,"objectname":"日","type":2003,"groupname":"System_Get","content":"遥调: System_Get 日 执行 23.00","ts":1000}]}`))
		case "/hisgoose/getRealGooseLimit":
			_, _ = w.Write([]byte(`{"success":"true","list":null,"list1":[{"id":2003,"desc":"遥调执行"}]}`))
		case "/play/setPlay":
			if r.Form.Get("param") != "reboot" {
				t.Errorf("reboot param = %q", r.Form.Get("param"))
			}
			_, _ = w.Write([]byte(`"ok"`))
		default:
			http.NotFound(w, r)
		}
	}))
}

func TestStatus(t *testing.T) {
	srv := fakeGateway(t)
	defer srv.Close()
	st, err := New(srv.URL).Status(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	if st.Version != "v2.6.1" || st.CPU != "9.0 %" || st.CPUTemp != "51.00 °C" || st.Disk != "17 %" {
		t.Fatalf("status %+v", st)
	}
	if st.Project != "BCT-CI-175KWH_V1.0" || st.DeviceID != "0000demo0001" || st.DeviceType != "emu2000n4p4" || st.DeviceName != "DLSOFT-DPU" {
		t.Fatalf("identity %+v", st)
	}
	want := map[string]bool{"Fert": true, "ConfigServer": true, "java": true, "Modbus": false}
	if len(st.Processes) != len(want) {
		t.Fatalf("processes %+v", st.Processes)
	}
	for _, p := range st.Processes {
		if p.Running != want[p.Name] {
			t.Errorf("%s running=%v", p.Name, p.Running)
		}
	}
}

func TestStatusUnreachable(t *testing.T) {
	if _, err := New("http://127.0.0.1:1").Status(context.Background()); err == nil {
		t.Fatal("expected error for unreachable gateway")
	}
}

func TestDayAlarms(t *testing.T) {
	srv := fakeGateway(t)
	defer srv.Close()
	list, err := New(srv.URL).DayAlarms(context.Background(), "2026-11-23", 500)
	if err != nil {
		t.Fatal(err)
	}
	if len(list) != 2 || list[0].Time != "23:22:00" || list[0].TypeName != "遥调执行" || list[0].Value != 22 || list[1].Time != "00:00:01" {
		t.Fatalf("alarms %+v", list)
	}
	active, err := New(srv.URL).ActiveAlarms(context.Background(), "2026-11-23")
	if err != nil || len(active) != 0 {
		t.Fatalf("active %v %v", active, err)
	}
}

func TestDo(t *testing.T) {
	srv := fakeGateway(t)
	defer srv.Close()
	if _, err := New(srv.URL).Do(context.Background(), ActionReboot); err != nil {
		t.Fatal(err)
	}
	if _, err := New(srv.URL).Do(context.Background(), "format_disk"); err == nil {
		t.Fatal("unknown action must fail")
	}
}

func TestValidBaseURL(t *testing.T) {
	for raw, ok := range map[string]bool{"http://172.17.0.1:20001": true, "https://x.kg": true, "ftp://x": false, "172.17.0.1:20001": false, "": false} {
		if ValidBaseURL(raw) != ok {
			t.Errorf("%q", raw)
		}
	}
}
