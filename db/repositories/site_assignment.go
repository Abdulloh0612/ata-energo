package repositories

import (
	"context"
	"errors"

	"ata-energo/types"

	"github.com/jackc/pgx/v5"
)

type rowQuerier interface {
	QueryRow(context.Context, string, ...any) pgx.Row
}

var ErrSiteAssignmentConflict = errors.New("site assignment changed or unavailable")

// SiteModemMatch связывает объект каталога с модемом, через который клиент уже получает данные.
const SiteModemMatch = `((s.provider_code='deye' AND m.connection->>'protocol'='deye_cloud')
	OR (s.provider_code='valueclouds' AND m.connection->>'protocol'='valueclouds_cloud'))
	AND m.connection->>'account_id'=s.credential_id::text AND m.connection->>'station_id'=s.external_id`

// ChangeSiteClient меняет явную привязку объекта при совпадении текущего владельца.
func ChangeSiteClient(ctx context.Context, db rowQuerier, siteID int64, previous, next *int64) ([]byte, error) {
	var body []byte
	err := db.QueryRow(ctx, `UPDATE provider_sites s SET client_id=$3
		WHERE s.id=$1 AND s.client_id IS NOT DISTINCT FROM $2::bigint
			AND ($3::bigint IS NULL OR (NOT s.archived AND EXISTS(SELECT 1 FROM clients c WHERE c.id=$3)))
			AND NOT EXISTS(SELECT 1 FROM modems m WHERE `+SiteModemMatch+`)
		RETURNING to_jsonb(s)`, siteID, previous, next).Scan(&body)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, ErrSiteAssignmentConflict
	}
	return body, err
}

func (r *ClientRepo) CreateWithSite(ctx context.Context, client *types.Client, user *types.User, siteID int64) error {
	return pgx.BeginFunc(ctx, r.pool, func(tx pgx.Tx) error {
		if user != nil {
			if err := insertUser(ctx, tx, user); err != nil {
				return err
			}
			client.UserID = &user.ID
		}
		if err := insertClient(ctx, tx, client); err != nil {
			return err
		}
		_, err := ChangeSiteClient(ctx, tx, siteID, nil, &client.ID)
		return err
	})
}
