package api

import (
	"context"
	"encoding/json"
	"fmt"
	"os"
	"strconv"
	"time"

	"ata-energo/middleware"
	"ata-energo/services"

	"github.com/gofiber/fiber/v2"
	"github.com/jackc/pgx/v5/pgxpool"
)

// refreshPendingOrders — перед показом журнала спрашивает Deye о незавершённых заказах этого инвертора
// за последние сутки (статус мог смениться, пока страница была закрыта). Ошибки не мешают журналу.
func refreshPendingOrders(c *fiber.Ctx, pool *pgxpool.Pool, deyeService *services.DeyeService, deviceID int64) {
	rows, err := pool.Query(c.UserContext(), `SELECT order_id FROM deye_control_log
		WHERE site_id=$1 AND device_id=$2 AND order_id IS NOT NULL
		  AND (order_status IS NULL OR order_status NOT IN (400,500,666))
		  AND created_at > now() - interval '1 day'
		ORDER BY created_at DESC LIMIT 10`, c.Params("id"), deviceID)
	if err != nil {
		return
	}
	var ids []int64
	for rows.Next() {
		var id int64
		if rows.Scan(&id) == nil {
			ids = append(ids, id)
		}
	}
	rows.Close()
	if len(ids) == 0 {
		return
	}
	client, device, _, err := stationInverter(c, pool, deyeService)
	if err != nil {
		return
	}
	ctx, cancel := context.WithTimeout(c.UserContext(), 20*time.Second)
	defer cancel()
	for _, id := range ids {
		res, err := client.GetOrder(ctx, id)
		if err != nil {
			continue
		}
		_, _ = pool.Exec(ctx, `UPDATE deye_control_log SET order_status=$3, ok=true,
			result=CASE WHEN $4<>'' THEN $4 ELSE result END, updated_at=now()
			WHERE device_id=$1 AND order_id=$2`, device.DeviceID, id, res.Status, clip(res.Error, 500))
	}
}

// registerSiteDeyeControl —удалённые настройки инверторов Deye для объектов каталога
// (те же команды, что /modems/{id}/deye/control, но инвертор находится по объекту и ID устройства Deye).
//
//	GET  /crm/sites/{id}/devices/{device}/settings             текущие настройки: система, батарея, TOU
//	POST /crm/sites/{id}/devices/{device}/control/{command}    команда (только admin), пишется в журнал
//	GET  /crm/sites/{id}/devices/{device}/orders/{orderId}     статус выполнения команды
//	GET  /crm/sites/{id}/devices/{device}/control-log          журнал изменений этого инвертора
func registerSiteDeyeControl(router fiber.Router, pool *pgxpool.Pool, deyeService *services.DeyeService) {
	// @Summary Настройки инвертора Deye: система, батарея, расписание TOU
	// @Tags CRM · Объекты
	// @Security BearerAuth
	// @Param id path string true "ID объекта"
	// @Param device path int true "ID устройства Deye"
	// @Success 200 {object} map[string]interface{}
	// @Router /crm/sites/{id}/devices/{device}/settings [get]
	router.Get("/sites/:id/devices/:device/settings", middleware.StaffOnly(), func(c *fiber.Ctx) error {
		client, device, _, err := stationInverter(c, pool, deyeService)
		if err != nil {
			return deyeFail(c, err)
		}
		ctx, cancel := context.WithTimeout(c.UserContext(), 45*time.Second)
		defer cancel()
		out := fiber.Map{"device_sn": device.DeviceSn}
		errs := fiber.Map{}
		if r, err := client.ConfigSystem(ctx, device.DeviceSn); err == nil {
			out["system"] = r
		} else {
			errs["system"] = "Deye не отдал настройки системы"
		}
		if r, err := client.ConfigBattery(ctx, device.DeviceSn); err == nil {
			out["battery"] = r
		} else {
			errs["battery"] = "Deye не отдал настройки батареи"
		}
		if r, err := client.ConfigTOU(ctx, device.DeviceSn); err == nil {
			out["tou"] = r
		} else {
			errs["tou"] = "Deye не отдал расписание TOU"
		}
		if len(errs) == 3 {
			return fiber.NewError(fiber.StatusBadGateway, "Deye Cloud не отдал настройки инвертора")
		}
		out["errors"] = errs
		c.Set("Cache-Control", "no-store")
		return c.JSON(out)
	})

	// @Summary Изменить настройку инвертора Deye (только администратор)
	// @Tags CRM · Объекты
	// @Security BearerAuth
	// @Param id path string true "ID объекта"
	// @Param device path int true "ID устройства Deye"
	// @Param command path string true "Команда" Enums(battery-mode,battery-parameter,battery-type,peak-shaving,smartload,energy-pattern,limit-control,power,solar-sell,tou-switch,tou,work-mode,dynamic)
	// @Param body body map[string]interface{} true "{params: JSON команды, before: значения до изменения}"
	// @Success 200 {object} map[string]interface{}
	// @Router /crm/sites/{id}/devices/{device}/control/{command} [post]
	router.Post("/sites/:id/devices/:device/control/:command", middleware.AdminOnly(), func(c *fiber.Ctx) error {
		fn, ok := DeyeCommands[c.Params("command")]
		if !ok {
			return detail(c, fiber.StatusNotFound, "Неизвестная команда.")
		}
		var in struct {
			Params json.RawMessage `json:"params"`
			Before json.RawMessage `json:"before"`
		}
		if err := json.Unmarshal(c.Body(), &in); err != nil || len(in.Params) == 0 {
			return detail(c, fiber.StatusBadRequest, "Нужны параметры команды.")
		}
		client, device, _, err := stationInverter(c, pool, deyeService)
		if err != nil {
			return deyeFail(c, err)
		}
		ctx, cancel := context.WithTimeout(c.UserContext(), 45*time.Second)
		defer cancel()
		res, cmdErr := fn(ctx, client, device.DeviceSn, in.Params)
		var before any
		if len(in.Before) > 0 {
			before = in.Before
		}
		result, orderID, okFlag := "", int64(0), false
		if cmdErr != nil {
			result = cmdErr.Error()
		} else if res != nil {
			okFlag, orderID, result = res.Success, res.OrderID, res.Msg
		}
		var userID *int64
		if u := middleware.GetUser(c); u != nil {
			userID = &u.ID
		}
		var logID int64
		// $8::bigint — иначе NULLIF($8,0) выводит int4, и orderId Deye (~8.7e14) переполняет его
		if err := pool.QueryRow(c.UserContext(), `INSERT INTO deye_control_log(site_id,device_id,device_sn,command,request,before,ok,order_id,result,user_id)
			VALUES($1,$2,$3,$4,$5,$6,$7,NULLIF($8::bigint,0),$9,$10) RETURNING id`,
			c.Params("id"), device.DeviceID, device.DeviceSn, c.Params("command"), in.Params, before, okFlag, orderID, clip(result, 500), userID).Scan(&logID); err != nil {
			fmt.Fprintf(os.Stderr, "deye_control_log insert: %v\n", err)
		}
		if cmdErr != nil {
			return deyeFail(c, cmdErr)
		}
		// pending: Deye передал команду без orderId (код 1106000) — UI перечитывает значение сам
		pending := !res.Success && res.OrderID == 0 && res.Msg != ""
		return c.JSON(fiber.Map{"log_id": logID, "order_id": res.OrderID, "success": res.Success, "pending": pending, "msg": res.Msg, "connection_status": res.ConnectionStatus})
	})

	// @Summary Статус выполнения команды Deye
	// @Tags CRM · Объекты
	// @Security BearerAuth
	// @Param id path string true "ID объекта"
	// @Param device path int true "ID устройства Deye"
	// @Param orderId path int true "orderId из ответа команды"
	// @Success 200 {object} map[string]interface{}
	// @Router /crm/sites/{id}/devices/{device}/orders/{orderId} [get]
	router.Get("/sites/:id/devices/:device/orders/:orderId", middleware.StaffOnly(), func(c *fiber.Ctx) error {
		orderID, err := strconv.ParseInt(c.Params("orderId"), 10, 64)
		if err != nil || orderID <= 0 {
			return fiber.ErrNotFound
		}
		client, device, _, err := stationInverter(c, pool, deyeService)
		if err != nil {
			return deyeFail(c, err)
		}
		res, err := client.GetOrder(c.UserContext(), orderID)
		if err != nil {
			return deyeFail(c, err)
		}
		_, _ = pool.Exec(c.UserContext(), `UPDATE deye_control_log SET order_status=$3, result=CASE WHEN $4<>'' THEN $4 ELSE result END, updated_at=now()
			WHERE device_id=$1 AND order_id=$2`, device.DeviceID, orderID, res.Status, clip(res.Error, 500))
		return c.JSON(res)
	})

	// @Summary Запросить с инвертора текущие настройки (dynamicControl/read), результат — GET .../dynamic/{orderId}
	// @Tags CRM · Объекты
	// @Security BearerAuth
	// @Param id path string true "ID объекта"
	// @Param device path int true "ID устройства Deye"
	// @Success 200 {object} map[string]interface{}
	// @Router /crm/sites/{id}/devices/{device}/dynamic-read [post]
	router.Post("/sites/:id/devices/:device/dynamic-read", middleware.StaffOnly(), func(c *fiber.Ctx) error {
		client, device, _, err := stationInverter(c, pool, deyeService)
		if err != nil {
			return deyeFail(c, err)
		}
		res, err := client.DynamicControlRead(c.UserContext(), device.DeviceSn)
		if err != nil {
			return deyeFail(c, err)
		}
		return c.JSON(res)
	})

	// @Summary Результат чтения настроек с инвертора (gridChargeAction, TOU и т. д.)
	// @Tags CRM · Объекты
	// @Security BearerAuth
	// @Param id path string true "ID объекта"
	// @Param device path int true "ID устройства Deye"
	// @Param orderId path int true "orderId из dynamic-read"
	// @Success 200 {object} map[string]interface{}
	// @Router /crm/sites/{id}/devices/{device}/dynamic/{orderId} [get]
	router.Get("/sites/:id/devices/:device/dynamic/:orderId", middleware.StaffOnly(), func(c *fiber.Ctx) error {
		orderID, err := strconv.ParseInt(c.Params("orderId"), 10, 64)
		if err != nil || orderID <= 0 {
			return fiber.ErrNotFound
		}
		client, _, _, err := stationInverter(c, pool, deyeService)
		if err != nil {
			return deyeFail(c, err)
		}
		res, err := client.DynamicControlReadResult(c.UserContext(), orderID)
		if err != nil {
			return deyeFail(c, err)
		}
		return c.JSON(res)
	})

	// @Summary Журнал изменений настроек инвертора
	// @Tags CRM · Объекты
	// @Security BearerAuth
	// @Param id path string true "ID объекта"
	// @Param device path int true "ID устройства Deye"
	// @Success 200 {array} map[string]interface{}
	// @Router /crm/sites/{id}/devices/{device}/control-log [get]
	router.Get("/sites/:id/devices/:device/control-log", middleware.StaffOnly(), func(c *fiber.Ctx) error {
		deviceID, err := strconv.ParseInt(c.Params("device"), 10, 64)
		if err != nil {
			return fiber.ErrNotFound
		}
		refreshPendingOrders(c, pool, deyeService, deviceID)
		return crmJSON(c, pool, `SELECT coalesce(jsonb_agg(to_jsonb(r) ORDER BY r.created_at DESC),'[]'::jsonb) FROM (
			SELECT l.id,l.command,l.request,l.before,l.ok,l.order_id,l.order_status,l.result,l.created_at,
				coalesce(nullif(u.first_name||' '||u.last_name,' '),u.username,'') AS user_name
			FROM deye_control_log l LEFT JOIN users u ON u.id=l.user_id
			WHERE l.site_id=$1 AND l.device_id=$2 ORDER BY l.created_at DESC LIMIT 100) r`, c.Params("id"), deviceID)
	})
}
