package main

import (
	"database/sql"
	"fmt"
	"log"
	"os"
	"sort"
	"strings"

	"gorm.io/driver/postgres"
	"gorm.io/driver/sqlite"
	"gorm.io/gorm"

	"sun-panel/initialize/database"
)

var legacyTableNames = map[string]string{
	"file":            "file",
	"item_icon":       "item_icon",
	"item_icon_group": "item_icon_group",
	"module_config":   "module_config",
	"system_setting":  "system_setting",
	"user_auth":       "user_auth",
	"user_config":     "user_config",
	"sso_config":      "sso_config",
	"user":            "user",
}

var pluralTables = map[string]string{
	"files": "file", "item_icons": "item_icon", "item_icon_groups": "item_icon_group",
	"module_configs": "module_config", "system_settings": "system_setting",
	"user_auths": "user_auth", "user_configs": "user_config", "sso_configs": "sso_config", "users": "user",
}

func env(name, fallback string) string {
	if value := os.Getenv(name); value != "" {
		return value
	}
	return fallback
}

func quote(name string) string { return `"` + strings.ReplaceAll(name, `"`, `""`) + `"` }

func main() {
	sqlitePath := env("SQLITE_PATH", "/app/database/database.db")
	pg := &database.PostgresConfig{
		Host: env("PGHOST", "127.0.0.1"), Port: env("PGPORT", "5432"),
		Username: env("PGUSER", "postgres"), Password: os.Getenv("PGPASSWORD"),
		Database: env("PGDATABASE", "sunpanel"), SSLMode: env("PGSSLMODE", "disable"),
	}
	src, err := gorm.Open(sqlite.Open(sqlitePath), &gorm.Config{})
	if err != nil { log.Fatalf("open sqlite: %v", err) }
	dst, err := gorm.Open(postgres.Open(fmt.Sprintf("host=%s port=%s user=%s password=%s dbname=%s sslmode=%s", pg.Host, pg.Port, pg.Username, pg.Password, pg.Database, pg.SSLMode)), &gorm.Config{})
	if err != nil { log.Fatalf("open postgres: %v", err) }
	if err = database.CreateDatabase(database.POSTGRES, dst); err != nil { log.Fatalf("create postgres schema: %v", err) }
	for plural, singular := range pluralTables {
		var pluralExists, singularExists bool
		dst.Raw("SELECT to_regclass(?) IS NOT NULL", plural).Scan(&pluralExists)
		dst.Raw("SELECT to_regclass(?) IS NOT NULL", singular).Scan(&singularExists)
		if pluralExists && !singularExists {
			if err := dst.Exec("ALTER TABLE " + quote(plural) + " RENAME TO " + quote(singular)).Error; err != nil { log.Fatalf("rename %s: %v", plural, err) }
		}
	}

	var tables []string
	if err = src.Raw("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name").Scan(&tables).Error; err != nil { log.Fatal(err) }
	priority := map[string]int{"user": 0, "user_config": 1, "user_auth": 1, "item_icon_group": 2, "item_icon": 3, "file": 4}
	sort.SliceStable(tables, func(i, j int) bool { return priority[tables[i]] < priority[tables[j]] })
	for _, table := range tables {
		if err := copyTable(src, dst, table); err != nil { log.Fatalf("copy %s: %v", table, err) }
	}
	resetPostgresSequences(dst, tables)
	log.Printf("migrated %d tables from %s to PostgreSQL %s/%s", len(tables), sqlitePath, pg.Host, pg.Database)
}

func resetPostgresSequences(db *gorm.DB, tables []string) {
	seen := map[string]bool{}
	for _, source := range tables {
		target := source
		if mapped, ok := legacyTableNames[source]; ok { target = mapped }
		if seen[target] { continue }
		seen[target] = true
		_ = db.Exec(`SELECT setval(pg_get_serial_sequence(?, 'id'), COALESCE(MAX(id), 1), true) FROM `+quote(target), target).Error
	}
}

func copyTable(src, dst *gorm.DB, table string) error {
	targetTable := table
	// Older SQLite builds used the singular table name while the current
	// model is migrated as plural by GORM.
	if mapped, ok := legacyTableNames[table]; ok {
		targetTable = mapped
	}
	if table == "file" {
		// A legacy SQLite database stored upload methods as strings (for
		// example "r2"), while the original model declared an integer.
		if err := dst.Exec(`ALTER TABLE "file" ALTER COLUMN "method" TYPE text USING "method"::text`).Error; err != nil {
			return err
		}
	}
	var cols []struct { Name string `gorm:"column:name"`; Type string `gorm:"column:type"` }
	if err := src.Raw("PRAGMA table_info(" + quote(table) + ")").Scan(&cols).Error; err != nil { return err }
	if len(cols) == 0 { return nil }
	var targetColumns []struct{ Name string `gorm:"column:column_name"` }
	if err := dst.Raw(`SELECT column_name FROM information_schema.columns WHERE table_schema='public' AND table_name=?`, targetTable).Scan(&targetColumns).Error; err != nil {
		return err
	}
	allowed := make(map[string]bool, len(targetColumns))
	for _, c := range targetColumns { allowed[c.Name] = true }
	selected := make([]int, 0, len(cols))
	selectedNames := make([]string, 0, len(cols))
	for i, c := range cols {
		if allowed[c.Name] {
			selected = append(selected, i)
			selectedNames = append(selectedNames, quote(c.Name))
		}
	}
	if len(selected) == 0 { return nil }
	var rows *sql.Rows
	var err error
	rows, err = src.Raw("SELECT * FROM " + quote(table)).Rows()
	if err != nil { return err }
	defer rows.Close()
	placeholders := make([]string, len(selected))
	for i := range selected { placeholders[i] = fmt.Sprintf("$%d", i+1) }
	updates := make([]string, 0, len(selectedNames))
	for _, name := range selectedNames {
		if name != `"id"` { updates = append(updates, name+"=EXCLUDED."+name) }
	}
	conflict := " ON CONFLICT DO NOTHING"
	if len(updates) > 0 {
		if containsID := len(selectedNames) > 0 && selectedNames[0] == `"id"`; containsID {
			conflict = " ON CONFLICT (\"id\") DO UPDATE SET " + strings.Join(updates, ",")
		}
	}
	stmt := "INSERT INTO " + quote(targetTable) + " (" + strings.Join(selectedNames, ",") + ") VALUES (" + strings.Join(placeholders, ",") + ")" + conflict
	count := 0
	for rows.Next() {
		values := make([]any, len(cols)); targets := make([]any, len(cols))
		for i := range values { targets[i] = &values[i] }
		if err := rows.Scan(targets...); err != nil { return err }
		selectedValues := make([]any, len(selected))
		for i, sourceIndex := range selected { selectedValues[i] = values[sourceIndex] }
		if err := dst.Exec(stmt, selectedValues...).Error; err != nil { return fmt.Errorf("row %d: %w", count, err) }
		count++
	}
	if err := rows.Err(); err != nil { return err }
	log.Printf("%s: %d rows", table, count)
	return nil
}
