package store

import (
	"database/sql/driver"
	"encoding/json"
	"fmt"
)

// TrackPrize is one ranked prize on a sponsor's challenge track, e.g. {"1st", "$300 Amazon gift card"}.
type TrackPrize struct {
	Place string `json:"place"`
	Prize string `json:"prize"`
}

// TrackPrizes implements sql.Scanner and driver.Valuer for the sponsors.challenge_prizes JSONB column.
type TrackPrizes []TrackPrize

func (p *TrackPrizes) Scan(src any) error {
	if src == nil {
		*p = TrackPrizes{}
		return nil
	}

	var b []byte
	switch v := src.(type) {
	case []byte:
		b = v
	case string:
		b = []byte(v)
	default:
		return fmt.Errorf("TrackPrizes.Scan: unsupported type %T", src)
	}

	if len(b) == 0 {
		*p = TrackPrizes{}
		return nil
	}

	var prizes []TrackPrize
	if err := json.Unmarshal(b, &prizes); err != nil {
		return err
	}
	if prizes == nil {
		prizes = []TrackPrize{}
	}
	*p = prizes
	return nil
}

func (p TrackPrizes) Value() (driver.Value, error) {
	if p == nil {
		// The column is NOT NULL, so an unset slice still has to serialize.
		return []byte("[]"), nil
	}
	return json.Marshal([]TrackPrize(p))
}
