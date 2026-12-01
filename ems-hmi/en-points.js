/* English names for gateway points — only when the UI language is English (localStorage.cLan == "en").
   Loaded by the overridden CurveQuery.html (DataQuery). Keys: exact Chinese name, or a template where
   every number is replaced by "#" (numbers are put back in the same order). */
(function () {
  var lang = "";
  try { lang = localStorage["cLan"] || ""; } catch (e) {}
  if (lang !== "en") return;

  var D = {
    // ---- measurements ----
    "A相电压": "Phase A voltage", "B相电压": "Phase B voltage", "C相电压": "Phase C voltage",
    "A相电流": "Phase A current", "B相电流": "Phase B current", "C相电流": "Phase C current",
    "BATT电压": "Battery voltage", "母线电流": "Bus current",
    "BMS在线数量": "BMS online count", "BMS平均电压": "BMS average voltage",
    "PCS#功率(-充/+放)": "PCS# power (-chg/+dsg)",
    "PCS主机地址": "PCS master address", "PCS启动延时变量": "PCS start delay counter",
    "PCS在线数量": "PCS online count", "PCS开关(0关/1开)": "PCS switch (0 off/1 on)",
    "PCS开机数量": "PCS running count", "PCS总功率(+放/-充)": "PCS total power (+dsg/-chg)",
    "PCS故障复位写1复位重启": "PCS fault reset (write 1 = reset and restart)",
    "PCS故障数量": "PCS fault count", "PCS离网平均功率(+放/-充)": "PCS off-grid avg power (+dsg/-chg)",
    "PCS自动故障复位1使能": "PCS auto fault reset (1 = enable)",
    "PV在线数量": "PV online count", "PV开关延时变量": "PV switch delay counter",
    "VSG一次调压系数": "VSG primary voltage regulation coef.", "VSG一次调频系数": "VSG primary frequency regulation coef.",
    "VSG使能": "VSG enable", "VSG功能均衡状态(1启动)": "VSG balancing state (1 = active)",
    "VSG均衡使能(需硬件支持)": "VSG balancing enable (needs hardware support)", "VSG均衡功率": "VSG balancing power",
    "VSG开启压差(母线总压)": "VSG start voltage diff. (total bus voltage)",
    "VSG无功功率设置点": "VSG reactive power setpoint", "VSG无功惯性时间常数": "VSG reactive inertia time constant",
    "VSG有功功率设置点": "VSG active power setpoint", "VSG有功惯性时间常数": "VSG active inertia time constant",
    "VSG电压基准设置点": "VSG voltage reference setpoint", "VSG阻尼系数": "VSG damping coef.",
    "VSG频率基准设置点": "VSG frequency reference setpoint",
    "下设有功充电/放电功率": "Active charge/discharge power setpoint",
    "交流输出总有功功率": "AC output total active power",
    "充电光伏带载比例(0-100%)": "PV load share while charging (0-100%)",
    "充电最大功率(C)": "Max charge power (C)",
    "充电模块在线数量": "Charger modules online", "充电模块开关标志(0关/开)": "Charger modules switch flag (0 off/on)",
    "充电模块总功率": "Charger modules total power", "充电模块组#功率(#关)": "Charger group # power (0 = off)",
    "光伏功率百分比": "PV power %", "光伏平均功率": "PV average power",
    "光伏开关(0关/1开)": "PV switch (0 off/1 on)", "光伏总功率": "PV total power",
    "关口表": "Grid meter", "关口表#": "Grid meter #", "关口表在线数量": "Grid meters online",
    "电网表": "Utility meter", "电网表#": "Utility meter #",
    "分": "Minute", "时": "Hour", "日": "Day", "月": "Month", "年": "Year",
    "剩余容量": "Remaining capacity", "满充容量": "Full charge capacity",
    "发电机关闭阈值": "Generator stop threshold", "发电机开启阈值": "Generator start threshold", "发电机状态": "Generator status",
    "变压器过载补电最大功率(KW)": "Transformer overload support max power (kW)",
    "变压器过载补电比例(0-100%)": "Transformer overload support ratio (0-100%)",
    "均衡关闭时间(时)": "Balancing stop time (h)", "均衡开关(0关/1开)": "Balancing switch (0 off/1 on)",
    "均衡开启压差(V)": "Balancing start voltage diff. (V)", "均衡开始时间(时)": "Balancing start time (h)",
    "均衡标志(1需要均衡)": "Balancing flag (1 = needed)", "均衡状态(0关/1开)": "Balancing state (0 off/1 on)",
    "市电补充使能(0关/1开)": "Grid top-up enable (0 off/1 on)", "市电补充关闭单体电压": "Grid top-up stop cell voltage",
    "市电补充关闭时间(H)": "Grid top-up stop time (h)", "市电补充开启单体电压": "Grid top-up start cell voltage",
    "市电补充开始时间(时)": "Grid top-up start time (h)", "市电补充最大功率(C)": "Grid top-up max power (C)",
    "并机号(1主机)": "Parallel ID (1 = master)", "并网/离网状态": "On-grid/off-grid state",
    "并网PCS可放电数量": "On-grid PCS available for discharge",
    "并网充电关闭时间": "On-grid charge stop time", "并网充电开始时间": "On-grid charge start time",
    "并网单PCS最大放电功率": "On-grid max discharge power per PCS",
    "并网变压器过载补偿开关": "On-grid transformer overload compensation switch",
    "并网放电关闭时间": "On-grid discharge stop time", "并网放电开始时间": "On-grid discharge start time",
    "并网最大放电负载占比(0-100%)": "On-grid max discharge load share (0-100%)",
    "并网电网功率": "Grid power", "并网电网反电吸收开关": "Grid reverse power absorption switch",
    "并网系统额外功率补偿(KW)": "On-grid extra power compensation (kW)",
    "并网逆变器过载保护阈值(KW)": "On-grid inverter overload protection threshold (kW)",
    "开机/关机指令": "Start/stop command", "故障复位指令": "Fault reset command", "远程关机": "Remote shutdown",
    "恒压充电电池电压阈值(V)": "Constant-voltage charge threshold (V)",
    "涓流充电功率(C)": "Trickle charge power (C)", "涓流充电电池电压阈值(V)": "Trickle charge voltage threshold (V)",
    "满电光伏带载比例(0-100%)": "PV load share when full (0-100%)",
    "最低单体电压值": "Min cell voltage", "最高单体电压值": "Max cell voltage",
    "最大BMS母线电压": "Max BMS bus voltage", "最小BMS母线电压": "Min BMS bus voltage",
    "最大单体电池充电电压(V)": "Max cell charge voltage (V)", "最小单体电池放电电压(V)": "Min cell discharge voltage (V)",
    "最大单体电池电压": "Max cell voltage", "最小单体电池电压": "Min cell voltage",
    "最大单体电池电压电流": "Current at max cell voltage", "最小单体电池电压电流": "Current at min cell voltage",
    "最大需量": "Max demand", "最大需量时间": "Max demand time",
    "最高环境温度(℃)": "Max ambient temperature (°C)", "环境温度": "Ambient temperature",
    "有功功率": "Active power", "有功功率设置百分比": "Active power setpoint %",
    "烟感报警(0正常/1报警)": "Smoke alarm (0 normal/1 alarm)",
    "瞬时A相有功功率": "Phase A active power", "瞬时B相有功功率": "Phase B active power", "瞬时C相有功功率": "Phase C active power",
    "瞬时总无功功率": "Total reactive power", "瞬时总有功功率": "Total active power", "瞬时总视在功率": "Total apparent power",
    "离网0/并网1": "Off-grid 0/on-grid 1", "系统关0/开1": "System off 0/on 1",
    "系统状态0关1放2充3满电4待机": "System state (0 off, 1 dsg, 2 chg, 3 full, 4 standby)",
    "负载总功率": "Total load power",
    "电池簇#(#ok#故障#欠压#满电)": "Battery rack # (0 ok, 1 fault, 2 undervolt., 3 full)",
    "风扇散热开启温度(℃)": "Fan start temperature (°C)",
    // ---- charger module signals (numbered 11..42) ----
    "交流输入故障#": "AC input fault #", "充电模块地址异常故障#": "Charger module address fault #",
    "关机失败#": "Shutdown failure #", "其他故障#": "Other fault #", "分组模式#": "Group mode #",
    "启动失败#": "Start failure #", "告警状态#": "Alarm state #", "工作状态#": "Working state #",
    "心跳帧#": "Heartbeat #", "操作指令#": "Operation command #", "故障状态#": "Fault state #",
    "泄放故障#": "Discharge (bleed) fault #", "电压输出范围#": "Output voltage range #", "电池电压#": "Battery voltage #",
    "直流输出欠压故障#": "DC output undervoltage fault #", "直流输出电压#": "DC output voltage #",
    "直流输出电流#": "DC output current #", "直流输出短路故障#": "DC output short-circuit fault #",
    "直流输出过压故障#": "DC output overvoltage fault #", "给定电压#": "Voltage setpoint #", "给定电流#": "Current setpoint #",
    "输入欠压告警#": "Input undervoltage alarm #", "输入缺相故障#": "Input phase loss fault #",
    "输入过压告警#": "Input overvoltage alarm #", "输出过流告警#": "Output overcurrent alarm #",
    "过温告警#": "Overtemperature alarm #", "过温故障#": "Overtemperature fault #",
    "通信故障#": "Communication fault #", "风扇故障#": "Fan fault #",
    // ---- signals (Yx) ----
    "BMS上下高压": "BMS HV on/off", "BMS上高压": "BMS HV on", "BMS下高压": "BMS HV off",
    "发电机": "Generator", "均衡模块": "Balancing module", "开关门": "Door open/close", "报警器": "Alarm siren",
    "烟感检测": "Smoke detection", "风扇": "Fan", "风扇控制": "Fan control", "充电桩": "Charging pile",
    // ---- protocols / channels ----
    "#标准规约": "#Standard protocols", "#转发规约": "#Forwarding protocols",
    "Goose转发": "GOOSE forwarding", "Goose采集": "GOOSE acquisition", "MMS转发": "MMS forwarding", "MMS采集": "MMS acquisition",
    "MQTT转发": "MQTT forwarding", "MQTT采集": "MQTT acquisition", "Modbus标准规约": "Modbus standard protocol",
    "Modbus转发规约": "Modbus forwarding protocol", "104标准规约": "IEC 104 standard protocol", "modbus标准规约": "Modbus standard protocol",
    "模拟服务": "Simulation service", "透传服务": "Pass-through service", "镜像服务": "Mirror service", "转发通道": "Forwarding channel",
    // ---- strategy scenes / steps ----
    "PCS停机": "PCS stop", "PCS启动": "PCS start", "PCS工作方式": "PCS operating mode", "PCS待机": "PCS standby",
    "PCS故障复归": "PCS fault reset", "PCS设置功率": "PCS set power", "PCS设置并离网": "PCS set on/off-grid",
    "PCS设置并网模式": "PCS set on-grid mode", "PCS设置离网模式": "PCS set off-grid mode",
    "停机": "Stop", "功率归零": "Power to zero", "启动PCS": "Start PCS", "场景控制": "Scene control",
    "并网": "On-grid", "离网": "Off-grid", "策略": "Strategy", "设恒交流功率模式": "Constant AC power mode",
    "#EMS功率指令，与goose功率指令对应关系  一行#数值，空格为间隔": "#EMS power command to GOOSE power command mapping; one row of numbers, space-separated",
    "#有功gooseRTU号 有功goose功率遥测号 有功EMSRTU号 有功EMS功率遥测号  无功gooseRTU号 有功goose功率遥测号 有功EMSRTU号 有功EMS功率遥测号":
      "#P GOOSE RTU, P GOOSE power TM, P EMS RTU, P EMS power TM, Q GOOSE RTU, Q GOOSE power TM, Q EMS RTU, Q EMS power TM",
    // ---- page labels that are hard-coded in Chinese ----
    "全局": "Global", "精准搜索": "Exact match", "曲线查询": "Data query",
    "参数配置": "Parameter config", "协议配置": "Protocol config", "采集协议配置说明": "Acquisition protocol notes",
    "遥测": "Telemetry", "遥信": "Telesignal", "电度": "Energy", "遥控": "Remote control", "遥调": "Remote setpoint",
    "名称": "Name", "序号": "No.", "描述": "Description", "是": "Yes", "否": "No", "无": "None",
    "启用": "Enabled", "未启用": "Disabled", "投运": "In service", "未投运": "Out of service",
    "保存": "Save", "取消": "Cancel", "确定": "OK", "关闭": "Close", "删除": "Delete", "修改": "Edit", "添加": "Add",
    "版本#": "Version #", "名称#": "Name #", "通道名称#": "Channel name #", "通道模板#": "Channel template #",
    "提示": "Notice", "结果反馈": "Result", "改动未保存。是否保存？": "Changes are not saved. Save them?"
  };

  var CJK = /[　-〿一-鿿＀-￯]/;
  function one(s) {
    if (!s || !CJK.test(s)) return s;
    var t = s.trim();
    if (D.hasOwnProperty(t)) return D[t];
    var nums = t.match(/\d+/g);
    if (nums) {
      var k = t.replace(/\d+/g, "#");
      if (D.hasOwnProperty(k)) { var i = 0; return D[k].replace(/#/g, function () { return nums[i++]; }); }
    }
    return s;
  }
  function tr(s) {
    if (typeof s !== "string" || !CJK.test(s)) return s;
    var r = one(s);
    if (r !== s) return r;
    if (s.indexOf(",") > -1) return s.split(",").map(one).join(",");   // CSV rows from *.cfg
    return s;
  }
  function walk(o) {
    if (typeof o === "string") return tr(o);
    if (Array.isArray(o)) { for (var i = 0; i < o.length; i++) o[i] = walk(o[i]); return o; }
    if (o && typeof o === "object") { for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) o[k] = walk(o[k]); }
    return o;
  }
  window.enPointName = tr;

  // Translate only the text between tags of a formatter's HTML result.
  function trHtml(h) {
    if (typeof h !== "string" || !CJK.test(h)) return h;
    if (h.indexOf("<") < 0) return tr(h);
    return h.replace(/>([^<>]+)</g, function (m, t) { return ">" + tr(t) + "<"; });
  }
  function esc(v) { return v == null ? "" : String(v).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;"); }
  function wrapCols(cols) {
    (cols || []).forEach(function (c) {
      if (!c || c.__en) return;
      var f = c.formatter || function (r, cell, v) { return esc(v); };
      c.formatter = function () { return trHtml(f.apply(this, arguments)); };
      c.__en = 1;
    });
    return cols;
  }
  // ParamConfig: display-only translation. Grid data, editors and saved files keep the original Chinese text.
  function hookGrid() {
    var S = window.Slick;
    if (!S || !S.Grid || S.Grid.__en) return;
    var G = S.Grid;
    var W = function (container, data, columns, options) {
      var g = new G(container, data, wrapCols(columns), options);
      var sc = g.setColumns;
      g.setColumns = function (cols) { return sc.call(g, wrapCols(cols)); };
      return g;
    };
    W.prototype = G.prototype; W.__en = 1;
    S.Grid = W;
  }
  window.enPointsHookGrid = hookGrid;
  hookGrid();
  function treeObserver() {
    if (!window.MutationObserver) return;
    var fix = function (root) {
      var els = root.querySelectorAll ? root.querySelectorAll(".ztree span.node_name") : [];
      for (var i = 0; i < els.length; i++) {
        var e = els[i], v = tr(e.textContent);
        if (v !== e.textContent) e.textContent = v;
      }
    };
    fix(document);
    new MutationObserver(function (ms) {
      for (var i = 0; i < ms.length; i++) for (var j = 0; j < ms[i].addedNodes.length; j++) {
        var n = ms[i].addedNodes[j];
        if (n.nodeType === 1) { if (n.matches && n.matches(".ztree span.node_name")) { var v = tr(n.textContent); if (v !== n.textContent) n.textContent = v; } else fix(n); }
      }
    }).observe(document.body, { childList: true, subtree: true });
  }

  var isDataQuery = /CurveQuery\.html/i.test(location.pathname);
  var URLS = /getFileDataByFilter|getCurveTreeData|getHisDataOneDay/;
  function hook() {
    if (!isDataQuery) return true;   // response rewriting only on the read-only DataQuery page
    var $ = window.jQuery;
    if (!$ || !$.ajaxSetup) return false;
    $.ajaxSetup({
      dataFilter: function (raw, type) {
        if (!this || !URLS.test(this.url || "") || typeof raw !== "string" || !CJK.test(raw)) return raw;
        try { return JSON.stringify(walk(JSON.parse(raw))); } catch (e) { return raw; }
      }
    });
    return true;
  }
  if (!hook()) document.addEventListener("DOMContentLoaded", hook);

  // Static labels left in Chinese after the page's own i18n ran (skip scripts, inputs and grids).
  function labels() {
    var w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, {
      acceptNode: function (n) {
        var p = n.parentNode && n.parentNode.closest ? n.parentNode.closest("script,style,textarea,.slick-viewport,.ztree,option") : null;
        return p ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT;
      }
    }, false), n;
    while ((n = w.nextNode())) { var t = n.nodeValue.trim(); if (!t) continue; var v = one(t); if (v !== t) n.nodeValue = n.nodeValue.replace(t, v); }
    document.title = one(document.title);
  }
  function start() {
    labels(); setTimeout(labels, 1500); setTimeout(labels, 4000);
    if (!isDataQuery) treeObserver();
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start); else start();
})();
