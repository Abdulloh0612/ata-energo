package api

import (
	"strconv"
	"strings"

	"ata-energo/middleware"
	"ata-energo/types"
	"github.com/gofiber/fiber/v2"
	"github.com/jackc/pgx/v5/pgxpool"
)

func registerManualSites(router fiber.Router, pool *pgxpool.Pool) {
	save := func(c *fiber.Ctx) error {
		grant := middleware.GetUser(c).EffectiveDataGrants()["sites"]
		creating := c.Method() == fiber.MethodPost
		if creating && !grant.Create || !creating && !grant.Edit {
			return fiber.ErrForbidden
		}
		var input struct {
			Name    string `json:"name"`
			Address string `json:"address"`
		}
		if err := c.BodyParser(&input); err != nil {
			return fiber.ErrBadRequest
		}
		input.Name = strings.TrimSpace(input.Name)
		input.Address = strings.TrimSpace(input.Address)
		if input.Name == "" || len([]rune(input.Name)) > 160 || len([]rune(input.Address)) > 300 {
			return fiber.NewError(400, "Укажите название до 160 символов и адрес до 300 символов.")
		}
		if creating {
			c.Status(fiber.StatusCreated)
			return crmJSON(c, pool, `INSERT INTO provider_sites(provider_code,external_id,name,address,status)
				VALUES ('local','manual:'||gen_random_uuid(),$1,$2,'empty')
				RETURNING jsonb_build_object('id','s'||id::text)`, input.Name, input.Address)
		}
		id, err := manualSiteID(c)
		if err != nil {
			return err
		}
		return crmJSON(c, pool, `UPDATE provider_sites SET name=$1,address=$2
			WHERE id=$3 AND provider_code='local' AND external_id LIKE 'manual:%'
			RETURNING jsonb_build_object('id','s'||id::text)`, input.Name, input.Address, id)
	}
	router.Post("/sites", save)
	router.Patch("/sites/:id", save)
	router.Delete("/sites/:id", func(c *fiber.Ctx) error {
		if !middleware.GetUser(c).EffectiveDataGrants()["sites"].Delete {
			return fiber.ErrForbidden
		}
		id, err := manualSiteID(c)
		if err != nil {
			return err
		}
		tag, err := pool.Exec(c.UserContext(), `DELETE FROM provider_sites
			WHERE id=$1 AND provider_code='local' AND external_id LIKE 'manual:%'`, id)
		if err != nil {
			return err
		}
		if tag.RowsAffected() == 0 {
			return fiber.ErrNotFound
		}
		return c.SendStatus(fiber.StatusNoContent)
	})
}

func manualSiteID(c *fiber.Ctx) (int64, error) {
	value, ok := strings.CutPrefix(c.Params("id"), "s")
	id, err := strconv.ParseInt(value, 10, 64)
	if !ok || err != nil || id <= 0 {
		return 0, fiber.ErrNotFound
	}
	return id, nil
}

func siteFields(u *types.User) []string {
	fields := []string{}
	if u.IsCustomCRMRole() && !u.CanViewData("clients") {
		fields = append(fields, "client_id", "client_name")
	}
	if u.IsCustomCRMRole() && !u.CanViewData("devices") {
		fields = append(fields, "modem_ids", "device_count", "devices")
	}
	return fields
}
