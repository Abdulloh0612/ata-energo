package repositories

import (
	"context"

	"ata-energo/types"
	"github.com/jackc/pgx/v5/pgxpool"
)

type PriceOffers struct{ Pool *pgxpool.Pool }

func (r PriceOffers) List(ctx context.Context) ([]types.PriceRecord, error) {
	rows, err := r.Pool.Query(ctx, "SELECT id, revision, offer FROM price_offers ORDER BY id")
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	records := []types.PriceRecord{}
	for rows.Next() {
		var record types.PriceRecord
		if err := rows.Scan(&record.ID, &record.Revision, &record.Offer); err != nil {
			return nil, err
		}
		records = append(records, record)
	}
	return records, rows.Err()
}

func (r PriceOffers) Update(ctx context.Context, record *types.PriceRecord) error {
	return r.Pool.QueryRow(ctx, `UPDATE price_offers SET offer=$1, revision=revision+1
		WHERE id=$2 AND revision=$3 RETURNING revision`, record.Offer, record.ID, record.Revision).Scan(&record.Revision)
}
