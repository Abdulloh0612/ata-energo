package api

import (
	"errors"
	"strings"

	"ata-energo/db/repositories"
	"ata-energo/middleware"
	"ata-energo/types"

	"github.com/gofiber/fiber/v2"
	"github.com/jackc/pgx/v5"
)

// Public reads are registered before the CRM middleware. Writes always require an admin JWT.
func RegisterPriceOffers(api fiber.Router, repo repositories.PriceOffers, auth fiber.Handler) {
	// @Summary Получить открытый каталог комплектов
	// @Tags Price offers
	// @Success 200 {array} types.PriceRecord
	// @Router /price-offers [get]
	api.Get("/price-offers", func(c *fiber.Ctx) error {
		offers, err := repo.List(c.UserContext())
		if err != nil {
			return err
		}
		c.Set(fiber.HeaderCacheControl, "no-store")
		return c.JSON(offers)
	})
	// @Summary Изменить предложение с проверкой версии
	// @Tags Price offers
	// @Security BearerAuth
	// @Param id path string true "Код комплекта"
	// @Param body body types.PriceRecord true "Предложение и текущая версия"
	// @Success 200 {object} types.PriceRecord
	// @Failure 400,401,403,409 {object} DetailResponse
	// @Router /price-offers/{id} [put]
	api.Put("/price-offers/:id", auth, middleware.AdminOnly(), func(c *fiber.Ctx) error {
		var record types.PriceRecord
		if len(c.Body()) > 256*1024 {
			return fiber.ErrRequestEntityTooLarge
		}
		if err := c.BodyParser(&record); err != nil {
			return fiber.ErrBadRequest
		}
		record.ID = c.Params("id")
		if record.Revision < 1 || !validPriceOffer(record.Offer) {
			return c.Status(fiber.StatusBadRequest).JSON(fiber.Map{"detail": "Проверьте параметры, суммы и заполнение строк комплекта."})
		}
		err := repo.Update(c.UserContext(), &record)
		if errors.Is(err, pgx.ErrNoRows) {
			return c.Status(fiber.StatusConflict).JSON(fiber.Map{"detail": "Предложение изменилось. Скопируйте нужные правки и откройте актуальную версию."})
		}
		if err != nil {
			return err
		}
		return c.JSON(record)
	})
}

func validPriceOffer(o types.PriceOffer) bool {
	if strings.TrimSpace(o.Title) == "" || o.KW <= 0 || o.KW > 1000000 || (o.Phases != 1 && o.Phases != 3) {
		return false
	}
	if len(o.Equipment) == 0 || o.Extras == nil || o.Installation == nil {
		return false
	}
	for _, n := range []float64{o.EquipmentTotal, o.InstallationTotal, o.Total, o.EquipmentUSD, o.TotalUSD} {
		if n < 0 || n > 1e12 {
			return false
		}
	}
	for _, row := range o.Equipment {
		if strings.TrimSpace(row.Kind) == "" || strings.TrimSpace(row.Quantity) == "" || strings.TrimSpace(row.UnitPrice) == "" || strings.TrimSpace(row.Amount) == "" {
			return false
		}
	}
	for _, row := range o.Extras {
		if strings.TrimSpace(row.Name) == "" || strings.TrimSpace(row.Price) == "" {
			return false
		}
	}
	for _, row := range o.Installation {
		if strings.TrimSpace(row.Name) == "" || strings.TrimSpace(row.Price) == "" {
			return false
		}
	}
	return true
}
