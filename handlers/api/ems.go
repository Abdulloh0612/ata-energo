package api

import (
	"context"
	"strconv"
	"strings"
	"time"

	"ata-energo/middleware"
	"ata-energo/pkg/emsgw"
	"ata-energo/services"
	"ata-energo/types"

	"github.com/gofiber/fiber/v2"
	"github.com/jackc/pgx/v5/pgxpool"
)

type emsGatewayInput struct {
	Name     string `json:"name"`
	BaseURL  string `json:"base_url"`
	UIURL    string `json:"ui_url"`
	Note     string `json:"note"`
	IsActive *bool  `json:"is_active"`
}

const emsGatewayRow = `SELECT g.id,g.name,g.base_url,g.ui_url,g.note,g.is_active,g.online,g.last_seen_at,g.last_error,g.status,g.created_at FROM ems_gateways g`

// registerEMS — EMS-шлюзы на объектах: состояние, аварии, команды (только администратор).
//
//	GET    /crm/ems/gateways                        список
//	POST   /crm/ems/gateways                        добавить {name, base_url, ui_url, note}
//	GET    /crm/ems/gateways/{id}                   шлюз + журнал команд
//	PATCH  /crm/ems/gateways/{id}                   изменить
//	DELETE /crm/ems/gateways/{id}                   удалить
//	POST   /crm/ems/gateways/{id}/refresh           опросить сейчас
//	GET    /crm/ems/gateways/{id}/alarms?day=&kind= аварии: kind=active (текущие) | log (журнал за сутки)
//	POST   /crm/ems/gateways/{id}/actions/{action}  reboot | restart_fert | sync_time
func registerEMS(router fiber.Router, pool *pgxpool.Pool) {
	ems := router.Group("/ems", func(c *fiber.Ctx) error {
		if middleware.GetUser(c).Role != types.RoleAdmin {
			return fiber.ErrForbidden
		}
		c.Set("Cache-Control", "no-store")
		return c.Next()
	})

	// @Summary EMS-шлюзы: список
	// @Tags EMS
	// @Security BearerAuth
	// @Success 200 {array} map[string]interface{}
	// @Router /crm/ems/gateways [get]
	ems.Get("/gateways", func(c *fiber.Ctx) error {
		return crmJSON(c, pool, `SELECT coalesce(jsonb_agg(to_jsonb(r) ORDER BY r.name),'[]'::jsonb) FROM (`+emsGatewayRow+`) r`)
	})

	// @Summary EMS-шлюзы: добавить
	// @Tags EMS
	// @Security BearerAuth
	// @Router /crm/ems/gateways [post]
	ems.Post("/gateways", func(c *fiber.Ctx) error {
		var in emsGatewayInput
		if err := c.BodyParser(&in); err != nil || !validEMSInput(&in) {
			return detail(c, fiber.StatusBadRequest, "Укажите название и адрес шлюза (http://…).")
		}
		var id int64
		err := pool.QueryRow(c.UserContext(), `INSERT INTO ems_gateways(name,base_url,ui_url,note) VALUES($1,$2,$3,$4) ON CONFLICT (base_url) DO NOTHING RETURNING id`,
			in.Name, in.BaseURL, in.UIURL, in.Note).Scan(&id)
		if err != nil {
			return detail(c, fiber.StatusConflict, "Шлюз с таким адресом уже добавлен.")
		}
		go func() { _ = services.RefreshEMSGateway(context.Background(), pool, id, in.BaseURL) }()
		return c.Status(fiber.StatusCreated).JSON(fiber.Map{"id": id})
	})

	// @Summary EMS-шлюз и журнал команд
	// @Tags EMS
	// @Security BearerAuth
	// @Param id path int true "ID"
	// @Router /crm/ems/gateways/{id} [get]
	ems.Get("/gateways/:id", func(c *fiber.Ctx) error {
		return crmJSON(c, pool, `SELECT to_jsonb(r) || jsonb_build_object('actions', coalesce((
				SELECT jsonb_agg(jsonb_build_object('id',a.id,'action',a.action,'ok',a.ok,'result',a.result,'created_at',a.created_at,
					'user_name',trim(coalesce(u.first_name,'') || ' ' || coalesce(u.last_name,'')),'username',u.username) ORDER BY a.created_at DESC)
				FROM (SELECT * FROM ems_gateway_actions WHERE gateway_id=r.id ORDER BY created_at DESC LIMIT 30) a
				LEFT JOIN users u ON u.id=a.actor_id),'[]'::jsonb))
			FROM (`+emsGatewayRow+` WHERE g.id=$1) r`, c.Params("id"))
	})

	// @Summary EMS-шлюз: изменить
	// @Tags EMS
	// @Security BearerAuth
	// @Param id path int true "ID"
	// @Router /crm/ems/gateways/{id} [patch]
	ems.Patch("/gateways/:id", func(c *fiber.Ctx) error {
		var in emsGatewayInput
		if err := c.BodyParser(&in); err != nil || !validEMSInput(&in) {
			return detail(c, fiber.StatusBadRequest, "Укажите название и адрес шлюза (http://…).")
		}
		active := true
		if in.IsActive != nil {
			active = *in.IsActive
		}
		tag, err := pool.Exec(c.UserContext(), `UPDATE ems_gateways SET name=$2,base_url=$3,ui_url=$4,note=$5,is_active=$6,updated_at=now() WHERE id=$1`,
			c.Params("id"), in.Name, in.BaseURL, in.UIURL, in.Note, active)
		if err != nil {
			return detail(c, fiber.StatusConflict, "Шлюз с таким адресом уже добавлен.")
		}
		if tag.RowsAffected() == 0 {
			return fiber.ErrNotFound
		}
		return c.SendStatus(fiber.StatusNoContent)
	})

	// @Summary EMS-шлюз: удалить
	// @Tags EMS
	// @Security BearerAuth
	// @Param id path int true "ID"
	// @Router /crm/ems/gateways/{id} [delete]
	ems.Delete("/gateways/:id", func(c *fiber.Ctx) error {
		tag, err := pool.Exec(c.UserContext(), `DELETE FROM ems_gateways WHERE id=$1`, c.Params("id"))
		if err != nil {
			return err
		}
		if tag.RowsAffected() == 0 {
			return fiber.ErrNotFound
		}
		return c.SendStatus(fiber.StatusNoContent)
	})

	// @Summary EMS-шлюз: опросить сейчас
	// @Tags EMS
	// @Security BearerAuth
	// @Param id path int true "ID"
	// @Router /crm/ems/gateways/{id}/refresh [post]
	ems.Post("/gateways/:id/refresh", func(c *fiber.Ctx) error {
		id, base, err := emsGateway(c, pool)
		if err != nil {
			return err
		}
		if err := services.RefreshEMSGateway(c.UserContext(), pool, id, base); err != nil {
			return detail(c, fiber.StatusBadGateway, "Шлюз не отвечает: "+err.Error())
		}
		return crmJSON(c, pool, `SELECT to_jsonb(r) FROM (`+emsGatewayRow+` WHERE g.id=$1) r`, id)
	})

	// @Summary EMS-шлюз: аварии (kind=active — текущие, log — журнал за сутки day=YYYY-MM-DD)
	// @Tags EMS
	// @Security BearerAuth
	// @Param id path int true "ID"
	// @Router /crm/ems/gateways/{id}/alarms [get]
	ems.Get("/gateways/:id/alarms", func(c *fiber.Ctx) error {
		_, base, err := emsGateway(c, pool)
		if err != nil {
			return err
		}
		day := c.Query("day", time.Now().Format("2006-01-02"))
		if _, err := time.Parse("2006-01-02", day); err != nil {
			return detail(c, fiber.StatusBadRequest, "Дата в формате ГГГГ-ММ-ДД.")
		}
		limit, _ := strconv.Atoi(c.Query("limit", "500"))
		limit = max(1, min(limit, 5000))
		ctx, cancel := context.WithTimeout(c.UserContext(), 60*time.Second)
		defer cancel()
		client := emsgw.New(base)
		var list []emsgw.Alarm
		if c.Query("kind") == "active" {
			list, err = client.ActiveAlarms(ctx, day)
		} else {
			list, err = client.DayAlarms(ctx, day, limit)
		}
		if err != nil {
			return detail(c, fiber.StatusBadGateway, "Шлюз не отвечает: "+err.Error())
		}
		return c.JSON(fiber.Map{"day": day, "items": list})
	})

	// @Summary EMS-шлюз: команда (reboot | restart_fert | sync_time)
	// @Tags EMS
	// @Security BearerAuth
	// @Param id path int true "ID"
	// @Param action path string true "Команда"
	// @Router /crm/ems/gateways/{id}/actions/{action} [post]
	registerEMSAuditRead(ems, pool)

	ems.Post("/gateways/:id/actions/:action", func(c *fiber.Ctx) error {
		action := c.Params("action")
		if action != emsgw.ActionReboot && action != emsgw.ActionRestartFert && action != emsgw.ActionSyncTime {
			return detail(c, fiber.StatusBadRequest, "Неизвестная команда.")
		}
		id, base, err := emsGateway(c, pool)
		if err != nil {
			return err
		}
		ctx, cancel := context.WithTimeout(c.UserContext(), 45*time.Second)
		defer cancel()
		result, cmdErr := emsgw.New(base).Do(ctx, action)
		ok := cmdErr == nil
		if !ok {
			result = cmdErr.Error()
		}
		if _, err := pool.Exec(c.UserContext(), `INSERT INTO ems_gateway_actions(gateway_id,actor_id,action,ok,result) VALUES($1,$2,$3,$4,$5)`,
			id, middleware.GetUser(c).ID, action, ok, result); err != nil {
			return err
		}
		if !ok {
			return detail(c, fiber.StatusBadGateway, "Шлюз не выполнил команду: "+result)
		}
		return c.JSON(fiber.Map{"ok": true, "result": result})
	})
}

func validEMSInput(in *emsGatewayInput) bool {
	in.Name = strings.TrimSpace(in.Name)
	in.BaseURL = strings.TrimRight(strings.TrimSpace(in.BaseURL), "/")
	in.UIURL = strings.TrimSpace(in.UIURL)
	if in.UIURL != "" && !emsgw.ValidBaseURL(in.UIURL) {
		return false
	}
	return in.Name != "" && emsgw.ValidBaseURL(in.BaseURL)
}

// emsGateway — id и адрес шлюза из параметра :id (404, если нет).
func emsGateway(c *fiber.Ctx, pool *pgxpool.Pool) (int64, string, error) {
	id, err := strconv.ParseInt(c.Params("id"), 10, 64)
	if err != nil {
		return 0, "", fiber.ErrNotFound
	}
	var base string
	if err := pool.QueryRow(c.UserContext(), `SELECT base_url FROM ems_gateways WHERE id=$1`, id).Scan(&base); err != nil {
		return 0, "", fiber.ErrNotFound
	}
	return id, base, nil
}
