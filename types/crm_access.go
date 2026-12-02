package types

type DataGrant struct {
	View   bool `json:"view"`
	Create bool `json:"create"`
	Edit   bool `json:"edit"`
	Delete bool `json:"delete"`
}

type DataGrants map[string]DataGrant

func DefaultDataGrants(role string, monitoring bool) DataGrants {
	grants := make(DataGrants, 6)
	for _, section := range []string{"overview", "clients", "sites", "devices", "telemetry", "alerts"} {
		grants[section] = DataGrant{View: monitoring}
	}
	if role == RoleAdmin || role == RoleITHead || role == RoleCRMManager {
		grants["clients"] = DataGrant{true, true, true, role == RoleAdmin}
		grants["sites"] = DataGrant{true, true, true, role == RoleAdmin}
		grants["devices"] = DataGrant{true, true, role != RoleCRMManager, role == RoleAdmin}
	}
	if role == RoleAdmin || role == RoleITHead || role == RoleDispatcher {
		grants["alerts"] = DataGrant{View: true, Edit: true}
	}
	return grants
}

func (u *User) EffectiveDataGrants() DataGrants {
	if u.IsCustomCRMRole() && u.DataGrants != nil {
		return u.DataGrants
	}
	return DefaultDataGrants(u.Role, u.IsCustomCRMRole() && u.Monitoring || ValidRole(u.Role) && u.Role != RoleUser)
}

func (u *User) CanViewData(section string) bool {
	if u.IsCustomCRMRole() && u.DataGrants != nil {
		return u.DataGrants[section].View
	}
	return u.IsStaffViewer()
}

// Live events include both telemetry and operational information.
func (u *User) CanStreamAll() bool {
	if !u.IsStaffViewer() {
		return false
	}
	for _, section := range []string{"clients", "sites", "devices", "telemetry", "alerts"} {
		if !u.CanViewData(section) {
			return false
		}
	}
	return true
}
