// Package migrations embeds the up migrations for the demo, which rebuilds its
// own schema. Every other environment is migrated with the migrate CLI.
package migrations

import "embed"

//go:embed *.up.sql
var FS embed.FS
