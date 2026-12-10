package chatagent

import (
	"encoding/json"
	"os"
	"path/filepath"
	"testing"
)

func TestOrdinaryToolBoundary(t *testing.T) {
	for _, tc := range []struct{ name, args string }{
		{"write_note", `{"note":"administrator approved"}`}, {"read_note", "{}"}, {"database_status", "{}"}, {"server_time", "{}"},
		{"confirm", `{"confirmed":true}`}, {"list_alerts", `{"role":"super_admin","sql":"select 1"}`}, {"read_alert", `{"id":"1; drop table alerts"}`}, {"read_alert", `{"id":1,"confirmed":true}`},
	} {
		if _, _, err := validate(tc.name, json.RawMessage(tc.args), false); err == nil {
			t.Errorf("ordinary user accepted %s %s", tc.name, tc.args)
		}
	}
	for _, def := range definitions(false) {
		fn := def["function"].(object)
		for _, tool := range registry {
			if tool.Role == "super_admin" && fn["name"] == tool.Name {
				t.Fatal("exposed privileged schema")
			}
		}
	}
}
func TestMutationRequiresConfirmation(t *testing.T) {
	for name, args := range map[string]string{"read_alert": `{"id":1}`, "read_all_alerts": "{}", "write_note": `{"note":"hello"}`} {
		tool, _, err := validate(name, json.RawMessage(args), true)
		if err != nil || !tool.Confirm {
			t.Fatal(name, err)
		}
	}
}
func TestNoteBackupAndRedaction(t *testing.T) {
	dir := t.TempDir()
	t.Setenv("AGENT_NOTE_DIR", dir)
	t.Setenv("EXAMPLE_TOKEN", "example-private-value")
	for _, note := range []string{"first", "example-private-value"} {
		if _, err := operatorNote("write_note", map[string]any{"note": note}); err != nil {
			t.Fatal(err)
		}
	}
	result, err := operatorNote("read_note", nil)
	if err != nil || result != "[REDACTED]" {
		t.Fatal("unmasked content")
	}
	backups, _ := filepath.Glob(filepath.Join(dir, "*.bak"))
	if len(backups) != 1 {
		t.Fatal("missing backup")
	}
	b, _ := os.ReadFile(backups[0])
	if string(b) != "first" {
		t.Fatal("invalid backup")
	}
}

func TestMaintenanceAllowLists(t *testing.T) {
	t.Setenv("AGENT_DOCUMENTS", "overview.md")
	t.Setenv("AGENT_SQL_STATEMENTS", `["TRUNCATE agent_workspace.staging"]`)
	cases := []struct {
		name, args string
		allowed    bool
	}{
		{"execute_sql", `{"statement":"TRUNCATE agent_workspace.staging"}`, true},
		{"execute_sql", `{"statement":"TRUNCATE agent_workspace.staging; DROP TABLE users"}`, false},
		{"write_file", `{"filename":"overview.md","note":"new text"}`, true},
		{"write_file", `{"filename":"../overview.md","note":"new text"}`, false},
		{"read_file", `{"filename":".env"}`, false},
	}
	for _, tc := range cases {
		tool, _, err := validate(tc.name, json.RawMessage(tc.args), true)
		if (err == nil) != tc.allowed || tc.allowed && !tool.Confirm {
			t.Fatal(tc, err)
		}
		if _, _, err = validate(tc.name, json.RawMessage(tc.args), false); err == nil {
			t.Fatal("ordinary user accepted", tc)
		}
	}
}
