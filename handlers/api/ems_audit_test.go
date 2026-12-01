package api

import (
	"strings"
	"testing"
)

func TestClassifyEMSRequest(t *testing.T) {
	form := "application/x-www-form-urlencoded; charset=UTF-8"
	cases := []struct {
		method, uri, ctype, body string
		kind, summary            string
	}{
		{"POST", "/play/executeCmd", form, "executeCmd=ls+-la+%2Ftmp", "command", "Консоль: ls -la /tmp"},
		{"POST", "/realData/ycRemoteSettingData", form, "id=0&pid=60&data=1", "control", "Уставка yc-60-0 = 1"},
		{"POST", "/play/setPlay", form, "param=reboot", "control", "Команда шлюзу: reboot"},
		{"POST", "/file/saveFileData", form, "tableName=Yc.cfg&data=x", "config", "Изменение настроек (file/saveFileData): Yc.cfg"},
		{"GET", "/param_config.html?v=1", "", "", "view", "Открыта страница param_config.html"},
		{"GET", "/js/dlsoft.js", "", "", "", ""},
		{"POST", "/file/getFileData", form, "tableName=Yc.cfg", "", ""},
		{"POST", "/play/getCpu", form, "", "", ""},
		{"GET", "/webssh", "", "", "command", "Подключение к SSH-терминалу в браузере"},
	}
	for _, c := range cases {
		ev := classifyEMSRequest(c.method, c.uri, c.ctype, []byte(c.body))
		if ev.kind != c.kind || ev.summary != c.summary {
			t.Errorf("%s %s: got (%q, %q), want (%q, %q)", c.method, c.uri, ev.kind, ev.summary, c.kind, c.summary)
		}
	}
}

func TestDecodeEMSBodyHidesPasswords(t *testing.T) {
	_, text := decodeEMSBody("application/x-www-form-urlencoded", []byte("userName=admin&passWord=secret"))
	if !strings.Contains(text, "passWord=***") || strings.Contains(text, "secret") {
		t.Fatalf("password not hidden: %q", text)
	}
}
