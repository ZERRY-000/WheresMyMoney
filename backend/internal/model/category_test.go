package model

import (
	"os"
	"regexp"
	"slices"
	"testing"
)

// The Go list and the DB's CHECK must allow the same names, or a color the handler
// accepts would fail on insert (500), or one the DB allows could never be set.
// When a later migration changes the CHECK, point this test at that file.
func TestCategoryColorsMatchMigration(t *testing.T) {
	sql, err := os.ReadFile("../../migrations/000009_category_color.up.sql")
	if err != nil {
		t.Fatal(err)
	}
	check := regexp.MustCompile(`CHECK \(color IN \(([^)]*)\)\)`).FindSubmatch(sql)
	if check == nil {
		t.Fatal("no CHECK (color IN (...)) in the migration")
	}
	var inDB []string
	for _, m := range regexp.MustCompile(`'([^']*)'`).FindAllSubmatch(check[1], -1) {
		inDB = append(inDB, string(m[1]))
	}
	if !slices.Equal(inDB, CategoryColors) {
		t.Errorf("migration CHECK = %v\nCategoryColors   = %v", inDB, CategoryColors)
	}
}
