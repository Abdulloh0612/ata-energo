package api

import (
	"ata-energo/middleware"
	"ata-energo/services"
	"ata-energo/types"

	"github.com/gofiber/fiber/v2"
)

// ClientHandler — /api/clients/ (admin, it_head — CRUD; dispatcher — просмотр).
type ClientHandler struct {
	clients *services.ClientService
}

func NewClientHandler(clients *services.ClientService) *ClientHandler {
	return &ClientHandler{clients: clients}
}

// List godoc
// @Summary Клиенты (+ модемы, количество устройств). Поиск: ?search=
// @Tags Clients
// @Security BearerAuth
// @Produce json
// @Param search query string false "Поиск"
// @Success 200 {array} types.ClientView
// @Router /clients/ [get]
func (h *ClientHandler) List(c *fiber.Ctx) error {
	list, err := h.clients.List(c.UserContext(), c.Query("search"))
	if err != nil {
		return err
	}
	for i := range list {
		filterClient(middleware.GetUser(c), &list[i])
	}
	return c.JSON(list)
}

// Get godoc
// @Summary Клиент
// @Tags Clients
// @Security BearerAuth
// @Param id path int true "ID"
// @Success 200 {object} types.ClientView
// @Router /clients/{id}/ [get]
func (h *ClientHandler) Get(c *fiber.Ctx) error {
	id, ok := paramID(c, "id")
	if !ok {
		return notFound(c)
	}
	v, err := h.clients.Get(c.UserContext(), id)
	if err != nil {
		return err
	}
	if v == nil {
		return notFound(c)
	}
	filterClient(middleware.GetUser(c), v)
	return c.JSON(v)
}

// Create godoc
// @Summary Создать клиента (+ логин для входа, + модем — устройства создаются сами)
// @Tags Clients
// @Security BearerAuth
// @Accept json
// @Param body body types.ClientWrite true "Клиент"
// @Success 201 {object} types.ClientView
// @Router /clients/ [post]
func (h *ClientHandler) Create(c *fiber.Ctx) error {
	var w types.ClientWrite
	if err := parseBody(c, &w); err != nil {
		return err
	}
	if w.SiteID != nil && !canChangeSiteClient(middleware.GetUser(c)) {
		return fiber.ErrForbidden
	}
	if u := middleware.GetUser(c); u.IsCustomCRMRole() && (w.ModemSerial != nil || w.ModemName != nil || w.HasGenerator != nil) && !u.EffectiveDataGrants()["devices"].Create {
		return fiber.ErrForbidden
	}
	v, err := h.clients.Create(c.UserContext(), w)
	if err != nil {
		return fail(c, err)
	}
	filterClient(middleware.GetUser(c), v)
	return c.Status(fiber.StatusCreated).JSON(v)
}

// Update godoc
// @Summary Изменить клиента, его логин и основной модем
// @Tags Clients
// @Security BearerAuth
// @Accept json
// @Param id path int true "ID"
// @Param body body types.ClientWrite true "Поля"
// @Success 200 {object} types.ClientView
// @Router /clients/{id}/ [patch]
// @Router /clients/{id}/ [put]
func (h *ClientHandler) Update(c *fiber.Ctx) error {
	id, ok := paramID(c, "id")
	if !ok {
		return notFound(c)
	}
	var w types.ClientWrite
	if err := parseBody(c, &w); err != nil {
		return err
	}
	if w.SiteID != nil {
		return fiber.NewError(400, "Используйте действие привязки объекта.")
	}
	if u := middleware.GetUser(c); u.IsCustomCRMRole() && (w.ModemSerial != nil || w.ModemName != nil || w.HasGenerator != nil) && !u.EffectiveDataGrants()["devices"].Edit {
		return fiber.ErrForbidden
	}
	v, err := h.clients.Update(c.UserContext(), id, w)
	if err != nil {
		return fail(c, err)
	}
	if v == nil {
		return notFound(c)
	}
	filterClient(middleware.GetUser(c), v)
	return c.JSON(v)
}

// Delete godoc
// @Summary Удалить клиента вместе с его аккаунтом
// @Tags Clients
// @Security BearerAuth
// @Param id path int true "ID"
// @Success 204
// @Router /clients/{id}/ [delete]
func (h *ClientHandler) Delete(c *fiber.Ctx) error {
	id, ok := paramID(c, "id")
	if !ok {
		return notFound(c)
	}
	v, err := h.clients.Get(c.UserContext(), id)
	if err != nil {
		return err
	}
	if v == nil {
		return notFound(c)
	}
	u := middleware.GetUser(c)
	if err := h.clients.Delete(c.UserContext(), id, !u.IsCustomCRMRole() || u.EffectiveDataGrants()["devices"].Delete); err != nil {
		return fail(c, err)
	}
	return c.SendStatus(fiber.StatusNoContent)
}

// Devices godoc
// @Summary Всё оборудование клиента
// @Tags Clients
// @Security BearerAuth
// @Param id path int true "ID"
// @Success 200 {array} types.DeviceView
// @Router /clients/{id}/devices/ [get]
func (h *ClientHandler) Devices(c *fiber.Ctx) error {
	id, ok := paramID(c, "id")
	if !ok {
		return notFound(c)
	}
	v, err := h.clients.Get(c.UserContext(), id)
	if err != nil {
		return err
	}
	if v == nil {
		return notFound(c)
	}
	list, err := h.clients.Devices(c.UserContext(), id)
	if err != nil {
		return err
	}
	for i := range list {
		filterDevice(middleware.GetUser(c), &list[i])
	}
	return c.JSON(list)
}

func filterClient(u *types.User, client *types.ClientView) {
	if u.IsCustomCRMRole() && !u.CanViewData("devices") {
		client.Modems = nil
		client.DevicesCount, client.OnlineCount = 0, 0
	}
}
