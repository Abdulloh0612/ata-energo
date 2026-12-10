package api

// Сайт мониторинга для клиентов (/monitoring): те же данные станций, что и страница объекта в CRM,
// но только по станциям клиента. Обработчики телеметрии и истории общие с CRM — здесь только
// проверка владения и архив энергии для облаков без истории по месяцам.

import (
	"strconv"
	"time"

	"ata-energo/middleware"
	"ata-energo/services"

	"github.com/gofiber/fiber/v2"
	"github.com/jackc/pgx/v5/pgxpool"
)

// ownSite пропускает запрос, только если объект :id принадлежит клиенту пользователя.
func ownSite(pool *pgxpool.Pool) fiber.Handler {
	return func(c *fiber.Ctx) error {
		u := middleware.GetUser(c)
		if u == nil || u.ClientID == nil {
			return fiber.ErrNotFound
		}
		var ok bool
		err := pool.QueryRow(c.UserContext(), installationQuery+`SELECT EXISTS(SELECT 1 FROM enriched
			WHERE id=$1 AND client_id=$2 AND NOT archived AND enabled)`, c.Params("id"), *u.ClientID).Scan(&ok)
		if err != nil {
			return err
		}
		if !ok {
			return fiber.NewError(fiber.StatusNotFound, "Станция не найдена")
		}
		return c.Next()
	}
}

type chatInput struct {
	Body string `json:"body"`
}

// RegisterMonitoring — маршруты /my/* сайта мониторинга (группа уже ограничена клиентами).
func RegisterMonitoring(my fiber.Router, pool *pgxpool.Pool, dy *services.DeyeService, archive *services.EnergyArchive, chat *services.ChatService) {
	own := ownSite(pool)
	// @Summary Станция клиента
	// @Tags Мониторинг клиента
	// @Security BearerAuth
	// @Param id path string true "ID станции из /my/sites"
	// @Success 200 {object} map[string]interface{}
	// @Router /my/sites/{id} [get]
	my.Get("/sites/:id", own, func(c *fiber.Ctx) error {
		return crmJSON(c, pool, installationQuery+`SELECT to_jsonb(s) FROM (SELECT id,name,address,status,timezone,provider_code,provider_name,
			installed_capacity_kwp,plant_system_type,last_synced_at,modem_ids FROM enriched WHERE id=$1) s`, c.Params("id"))
	})
	// @Summary Текущие потоки станции клиента
	// @Description Тот же ответ, что /crm/sites/{id}/telemetry.
	// @Tags Мониторинг клиента
	// @Security BearerAuth
	// @Param id path string true "ID станции"
	// @Success 200 {object} map[string]interface{}
	// @Router /my/sites/{id}/telemetry [get]
	my.Get("/sites/:id/telemetry", own, func(c *fiber.Ctx) error {
		c.Set("Cache-Control", "no-store")
		return siteTelemetry(c, pool, dy)
	})
	// @Summary История станции клиента
	// @Description Тот же ответ, что /crm/sites/{id}/history.
	// @Tags Мониторинг клиента
	// @Security BearerAuth
	// @Param id path string true "ID станции"
	// @Param mode query string true "D, M, Y или T" Enums(D,M,Y,T)
	// @Param date query string false "YYYY-MM-DD, YYYY-MM или YYYY"
	// @Param kind query string false "Для WattSeek: power или balance"
	// @Success 200 {object} map[string]interface{}
	// @Router /my/sites/{id}/history [get]
	my.Get("/sites/:id/history", own, func(c *fiber.Ctx) error {
		return siteCloudHistory(c, pool, dy)
	})
	// @Summary Аварии станции клиента за 30 дней
	// @Tags Мониторинг клиента
	// @Security BearerAuth
	// @Param id path string true "ID станции"
	// @Success 200 {object} map[string]interface{}
	// @Router /my/sites/{id}/alerts [get]
	my.Get("/sites/:id/alerts", own, func(c *fiber.Ctx) error {
		return siteCloudAlerts(c, pool, dy)
	})
	// @Summary Архив энергии станции по дням
	// @Description Для WattSeek и i.Solar: сервер раз в 30 минут сохраняет энергию дня и догружает прошлое.
	// @Tags Мониторинг клиента
	// @Security BearerAuth
	// @Param id path string true "ID станции"
	// @Param from query string true "YYYY-MM-DD, включительно"
	// @Param to query string true "YYYY-MM-DD, не включая"
	// @Success 200 {array} services.EnergyDay
	// @Router /my/sites/{id}/archive [get]
	my.Get("/sites/:id/archive", own, func(c *fiber.Ctx) error { return archiveDays(c, archive) })

	// ── чат с поддержкой ──────────────────────────────────────────────────────
	client := func(c *fiber.Ctx) (int64, error) {
		u := middleware.GetUser(c)
		if u == nil || u.ClientID == nil {
			return 0, fiber.NewError(fiber.StatusForbidden, "Аккаунт не привязан к клиенту")
		}
		return *u.ClientID, nil
	}
	// @Summary Переписка с поддержкой
	// @Tags Мониторинг клиента
	// @Security BearerAuth
	// @Param before query int false "Сообщения старше этого id"
	// @Param after query int false "Сообщения новее этого id"
	// @Success 200 {array} services.ChatMessage
	// @Router /my/chat [get]
	my.Get("/chat", func(c *fiber.Ctx) error {
		id, err := client(c)
		if err != nil {
			return err
		}
		list, err := chat.History(c.UserContext(), id, int64(c.QueryInt("before")), int64(c.QueryInt("after")), 50)
		if err != nil {
			return fail(c, err)
		}
		return c.JSON(list)
	})
	// @Summary Написать в поддержку
	// @Tags Мониторинг клиента
	// @Security BearerAuth
	// @Param body body chatInput true "Текст сообщения"
	// @Success 201 {object} services.ChatMessage
	// @Router /my/chat [post]
	my.Post("/chat", func(c *fiber.Ctx) error {
		id, err := client(c)
		if err != nil {
			return err
		}
		var in chatInput
		if err := c.BodyParser(&in); err != nil {
			return fiber.NewError(400, "Некорректный запрос")
		}
		m, err := chat.Post(c.UserContext(), id, middleware.GetUser(c), true, in.Body)
		if err != nil {
			return fail(c, err)
		}
		return c.Status(fiber.StatusCreated).JSON(m)
	})
	// @Summary Отметить ответы поддержки прочитанными
	// @Tags Мониторинг клиента
	// @Security BearerAuth
	// @Success 200 {object} map[string]interface{}
	// @Router /my/chat/read [post]
	my.Post("/chat/read", func(c *fiber.Ctx) error {
		id, err := client(c)
		if err != nil {
			return err
		}
		if err := chat.MarkRead(c.UserContext(), id, true); err != nil {
			return fail(c, err)
		}
		return c.JSON(fiber.Map{"ok": true})
	})
	// @Summary Число непрочитанных ответов поддержки
	// @Tags Мониторинг клиента
	// @Security BearerAuth
	// @Success 200 {object} map[string]interface{}
	// @Router /my/chat/unread [get]
	my.Get("/chat/unread", func(c *fiber.Ctx) error {
		id, err := client(c)
		if err != nil {
			return err
		}
		n, err := chat.Unread(c.UserContext(), id)
		if err != nil {
			return fail(c, err)
		}
		return c.JSON(fiber.Map{"count": n})
	})
}

// RegisterSiteArchive — архив энергии для сотрудника, который смотрит сайт мониторинга глазами клиента.
func RegisterSiteArchive(crm fiber.Router, archive *services.EnergyArchive) {
	// @Summary Архив энергии станции по дням
	// @Tags CRM · Объекты
	// @Security BearerAuth
	// @Param id path string true "ID объекта"
	// @Param from query string true "YYYY-MM-DD, включительно"
	// @Param to query string true "YYYY-MM-DD, не включая"
	// @Success 200 {array} services.EnergyDay
	// @Router /crm/sites/{id}/archive [get]
	crm.Get("/sites/:id/archive", middleware.StaffOnly(), func(c *fiber.Ctx) error { return archiveDays(c, archive) })
}

func archiveDays(c *fiber.Ctx, archive *services.EnergyArchive) error {
	from, err1 := time.Parse(time.DateOnly, c.Query("from"))
	to, err2 := time.Parse(time.DateOnly, c.Query("to"))
	if err1 != nil || err2 != nil || !to.After(from) || to.Sub(from) > 400*24*time.Hour {
		return fiber.NewError(400, "Укажите период from–to не длиннее 400 дней")
	}
	days, err := archive.Days(c.UserContext(), c.Params("id"), from.Format(time.DateOnly), to.Format(time.DateOnly))
	if err != nil {
		return err
	}
	return c.JSON(days)
}

// RegisterSupportChats — раздел «Чаты» CRM: переписки клиентов с поддержкой.
// Доступ — у сотрудников, которые видят клиентов.
func RegisterSupportChats(crm fiber.Router, chat *services.ChatService, telegram bool) {
	chats := crm.Group("/chats", func(c *fiber.Ctx) error {
		u := middleware.GetUser(c)
		if u == nil || !u.IsStaffViewer() || !u.CanViewData("clients") {
			return fiber.NewError(fiber.StatusForbidden, "Недостаточно прав")
		}
		return c.Next()
	})
	clientID := func(c *fiber.Ctx) (int64, error) {
		id, err := strconv.ParseInt(c.Params("client"), 10, 64)
		if err != nil || id <= 0 {
			return 0, fiber.ErrNotFound
		}
		return id, nil
	}
	// @Summary Переписки с клиентами
	// @Tags CRM · Чаты
	// @Security BearerAuth
	// @Success 200 {array} services.ChatConversation
	// @Router /crm/chats [get]
	chats.Get("", func(c *fiber.Ctx) error {
		list, err := chat.Conversations(c.UserContext())
		if err != nil {
			return fail(c, err)
		}
		return c.JSON(list)
	})
	// @Summary Сколько клиентов ждут ответа
	// @Tags CRM · Чаты
	// @Security BearerAuth
	// @Success 200 {object} map[string]interface{}
	// @Router /crm/chats/unread [get]
	chats.Get("/unread", func(c *fiber.Ctx) error {
		n, err := chat.UnreadTotal(c.UserContext())
		if err != nil {
			return fail(c, err)
		}
		return c.JSON(fiber.Map{"count": n, "telegram": telegram})
	})
	// @Summary Переписка с клиентом
	// @Tags CRM · Чаты
	// @Security BearerAuth
	// @Param client path int true "ID клиента"
	// @Param before query int false "Сообщения старше этого id"
	// @Param after query int false "Сообщения новее этого id"
	// @Success 200 {array} services.ChatMessage
	// @Router /crm/chats/{client} [get]
	chats.Get("/:client", func(c *fiber.Ctx) error {
		id, err := clientID(c)
		if err != nil {
			return err
		}
		list, err := chat.History(c.UserContext(), id, int64(c.QueryInt("before")), int64(c.QueryInt("after")), 50)
		if err != nil {
			return fail(c, err)
		}
		return c.JSON(list)
	})
	// @Summary Ответить клиенту
	// @Tags CRM · Чаты
	// @Security BearerAuth
	// @Param client path int true "ID клиента"
	// @Param body body chatInput true "Текст сообщения"
	// @Success 201 {object} services.ChatMessage
	// @Router /crm/chats/{client} [post]
	chats.Post("/:client", func(c *fiber.Ctx) error {
		id, err := clientID(c)
		if err != nil {
			return err
		}
		var in chatInput
		if err := c.BodyParser(&in); err != nil {
			return fiber.NewError(400, "Некорректный запрос")
		}
		m, err := chat.Post(c.UserContext(), id, middleware.GetUser(c), false, in.Body)
		if err != nil {
			return fail(c, err)
		}
		return c.Status(fiber.StatusCreated).JSON(m)
	})
	// @Summary Отметить сообщения клиента прочитанными
	// @Tags CRM · Чаты
	// @Security BearerAuth
	// @Param client path int true "ID клиента"
	// @Success 200 {object} map[string]interface{}
	// @Router /crm/chats/{client}/read [post]
	chats.Post("/:client/read", func(c *fiber.Ctx) error {
		id, err := clientID(c)
		if err != nil {
			return err
		}
		if err := chat.MarkRead(c.UserContext(), id, false); err != nil {
			return fail(c, err)
		}
		return c.JSON(fiber.Map{"ok": true})
	})
}
