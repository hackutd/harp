package store

import (
	"context"
	"database/sql"
)

// JuryTable is one person at one judging table, from the jury's CSV.
type JuryTable struct {
	Table      string `json:"table"`
	Email      string `json:"email"`
	Name       string `json:"name"`
	Project    string `json:"project"`
	DevpostURL string `json:"devpost_url"`
}

// JuryReport sums up the current list.
type JuryReport struct {
	Tables int `json:"tables"`
	People int `json:"people"`
	// Matched counts people with a Harp account, who see their table there.
	Matched int `json:"matched"`
	// Unmatched are the rows whose email has no Harp account. They are still
	// emailed.
	Unmatched []JuryTable `json:"unmatched"`
}

// JuryImport is what an import changed.
type JuryImport struct {
	Report JuryReport
	// Added are the rows the previous list didn't have: new people, or people
	// moved to another table. Only they are notified.
	Added   []JuryTable
	Removed int
}

type JuryStore struct {
	db *sql.DB
}

// juryOrder sorts table numbers naturally ("2" before "10").
const juryOrder = `ORDER BY length(j.table_number), j.table_number, j.email`

// Import replaces the list with rows, which must not repeat an email at one
// table. With dryRun it reports what the import would do and keeps the old list.
func (s *JuryStore) Import(ctx context.Context, rows []JuryTable, dryRun bool) (*JuryImport, error) {
	ctx, cancel := context.WithTimeout(ctx, QueryTimeoutDuration*2)
	defer cancel()

	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()

	n := len(rows)
	emails, tables, names, projects, urls := make([]string, n), make([]string, n), make([]string, n), make([]string, n), make([]string, n)
	for i, r := range rows {
		emails[i], tables[i], names[i], projects[i], urls[i] = r.Email, r.Table, r.Name, r.Project, r.DevpostURL
	}

	res, err := scoped(tx).ExecContext(ctx, `
		DELETE FROM jury_tables j
		WHERE j.hackathon_id = @hackathon_id AND NOT EXISTS (
			SELECT 1 FROM unnest($1::text[], $2::text[]) AS n(email, table_number)
			WHERE n.email::citext = j.email AND n.table_number = j.table_number)
	`, emails, tables)
	if err != nil {
		return nil, err
	}
	removed, err := res.RowsAffected()
	if err != nil {
		return nil, err
	}

	// xmax = 0 marks a row this statement inserted rather than updated.
	inserted, err := scoped(tx).QueryContext(ctx, `
		INSERT INTO jury_tables (hackathon_id, email, table_number, name, project, devpost_url)
		SELECT @hackathon_id, * FROM unnest($1::text[], $2::text[], $3::text[], $4::text[], $5::text[])
		ON CONFLICT (hackathon_id, email, table_number) DO UPDATE
			SET name = EXCLUDED.name, project = EXCLUDED.project, devpost_url = EXCLUDED.devpost_url
		RETURNING table_number, email, name, project, devpost_url, xmax = 0
	`, emails, tables, names, projects, urls)
	if err != nil {
		return nil, err
	}
	added := []JuryTable{}
	for inserted.Next() {
		var t JuryTable
		var isNew bool
		if err := inserted.Scan(&t.Table, &t.Email, &t.Name, &t.Project, &t.DevpostURL, &isNew); err != nil {
			inserted.Close()
			return nil, err
		}
		if isNew {
			added = append(added, t)
		}
	}
	inserted.Close()
	if err := inserted.Err(); err != nil {
		return nil, err
	}

	report, err := juryReport(ctx, tx)
	if err != nil {
		return nil, err
	}
	if !dryRun {
		if err := tx.Commit(); err != nil {
			return nil, err
		}
	}
	return &JuryImport{Report: *report, Added: added, Removed: int(removed)}, nil
}

func (s *JuryStore) Report(ctx context.Context) (*JuryReport, error) {
	ctx, cancel := context.WithTimeout(ctx, QueryTimeoutDuration)
	defer cancel()
	return juryReport(ctx, s.db)
}

func juryReport(ctx context.Context, q querier) (*JuryReport, error) {
	rows, err := scoped(q).QueryContext(ctx, `
		SELECT j.table_number, j.email, j.name, j.project, j.devpost_url,
		       EXISTS (SELECT 1 FROM users u WHERE u.email = j.email)
		FROM jury_tables j WHERE j.hackathon_id = @hackathon_id `+juryOrder)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	report := JuryReport{Unmatched: []JuryTable{}}
	tables, people, matched := map[string]bool{}, map[string]bool{}, map[string]bool{}
	for rows.Next() {
		var t JuryTable
		var onHarp bool
		if err := rows.Scan(&t.Table, &t.Email, &t.Name, &t.Project, &t.DevpostURL, &onHarp); err != nil {
			return nil, err
		}
		tables[t.Table], people[t.Email] = true, true
		if onHarp {
			matched[t.Email] = true
		} else {
			report.Unmatched = append(report.Unmatched, t)
		}
	}
	report.Tables, report.People, report.Matched = len(tables), len(people), len(matched)
	return &report, rows.Err()
}

// ForUser returns the tables of the user's email, empty when they have none.
func (s *JuryStore) ForUser(ctx context.Context, userID string) ([]JuryTable, error) {
	ctx, cancel := context.WithTimeout(ctx, QueryTimeoutDuration)
	defer cancel()

	rows, err := scoped(s.db).QueryContext(ctx, `
		SELECT j.table_number, j.email, j.name, j.project, j.devpost_url
		FROM jury_tables j JOIN users u ON u.email = j.email
		WHERE u.id = $1 AND j.hackathon_id = @hackathon_id `+juryOrder, userID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	tables := []JuryTable{}
	for rows.Next() {
		var t JuryTable
		if err := rows.Scan(&t.Table, &t.Email, &t.Name, &t.Project, &t.DevpostURL); err != nil {
			return nil, err
		}
		tables = append(tables, t)
	}
	return tables, rows.Err()
}
