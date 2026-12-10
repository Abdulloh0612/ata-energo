package middleware

import (
	"strings"

	"ata-energo/types"
	"github.com/gofiber/fiber/v2"
)

func customCRMAccess(c *fiber.Ctx, u *types.User) bool {
	path := strings.TrimSuffix(strings.ToLower(c.Path()), "/")
	if workOnlyRoute(path) {
		return true
	}
	parts := strings.Split(strings.TrimPrefix(path, "/api/"), "/")
	belongs := func(prefix string) bool {
		return path == prefix || strings.HasPrefix(path, prefix+"/")
	}
	view := u.CanViewData
	method := c.Method()
	switch {
	case belongs("/api/clients"):
		return allowsDataAction(u.EffectiveDataGrants()["clients"], method) && (!strings.HasSuffix(path, "/devices") || view("devices"))
	case belongs("/api/devices"):
		if strings.HasSuffix(path, "/history") {
			return view("devices") && view("telemetry") && isSafe(method)
		}
		return allowsDataAction(u.EffectiveDataGrants()["devices"], method) && (method != fiber.MethodPost || view("clients"))
	case belongs("/api/alerts"), path == "/api/crm/active-alerts":
		if isSafe(method) {
			return view("alerts")
		}
		return method == fiber.MethodPost && !strings.HasSuffix(path, "/response") && u.EffectiveDataGrants()["alerts"].Edit
	case belongs("/api/crm/equipment"):
		if isSafe(method) {
			return view("devices")
		}
		return method == fiber.MethodPut && u.EffectiveDataGrants()["devices"].Edit
	case belongs("/api/crm/chats"):
		// переписка с клиентами — тем, кто видит клиентов
		return view("clients")
	case belongs("/api/crm/generation"):
		return view("telemetry") && isSafe(method)
	case path == "/api/crm/providers":
		return view("sites") && isSafe(method)
	case belongs("/api/crm/sites"), belongs("/api/crm/valueclouds/sites"):
		if !view("sites") {
			return false
		}
		last := parts[len(parts)-1]
		switch last {
		case "weather":
			return isSafe(method)
		case "alerts":
			return view("alerts") && isSafe(method)
		case "live", "history", "telemetry":
			if last == "telemetry" && !view("devices") {
				return false
			}
			return view("telemetry") && (isSafe(method) || last == "history" && method == fiber.MethodPost && view("devices"))
		case "client":
			return method == fiber.MethodPut && view("clients") && u.EffectiveDataGrants()["sites"].Edit
		}
		if belongs("/api/crm/sites") && len(parts) <= 3 {
			return allowsDataAction(u.EffectiveDataGrants()["sites"], method)
		}
		return isSafe(method) && view("telemetry") && view("devices")
	default:
		return false
	}
}

func allowsDataAction(grant types.DataGrant, method string) bool {
	if !grant.View {
		return false
	}
	switch method {
	case fiber.MethodPost:
		return grant.Create
	case fiber.MethodPut, fiber.MethodPatch:
		return grant.Edit
	case fiber.MethodDelete:
		return grant.Delete
	}
	return isSafe(method)
}
