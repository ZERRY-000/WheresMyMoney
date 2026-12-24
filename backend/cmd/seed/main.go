// Seed fills the local DB with mock users, notebooks, categories and transactions,
// for trying paging and multi-notebook filtering. Dev only.
//
//	cd backend && go run ./cmd/seed          # stops if the seed users already exist
//	cd backend && go run ./cmd/seed -reset   # deletes the seed users' data first
//
// It goes through the normal services and repositories, so ids are UUID v7 and
// passwords are bcrypt hashes that login accepts. The random data is the same on
// every run (fixed seed); only the dates move with "now".
package main

import (
	"context"
	"errors"
	"flag"
	"fmt"
	"log/slog"
	"math/rand/v2"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgxpool"

	"wheresmymoney/config"
	"wheresmymoney/internal/model"
	"wheresmymoney/internal/repository"
	"wheresmymoney/internal/service"
)

const (
	seedEmailPattern = "%@seed.local" // every seed user's email ends with @seed.local
	seedPassword     = "password123"
	historyDays      = 365
)

type categorySpec struct {
	name     string
	typ      string
	color    string // one of model.CategoryColors
	topics   []string
	min, max int64 // amount range in satang
}

var categorySpecs = []categorySpec{
	{"Food", model.TypeExpense, "orange", []string{"ข้าวกลางวัน", "ข้าวเย็น", "กาแฟ", "Grab Food", "ขนม", "7-Eleven"}, 4000, 60000},
	{"Transport", model.TypeExpense, "blue", []string{"BTS", "MRT", "Grab", "น้ำมันรถ", "ทางด่วน"}, 1600, 150000},
	{"Shopping", model.TypeExpense, "pink", []string{"Shopee", "Lazada", "เสื้อผ้า", "Uniqlo", "IKEA"}, 19900, 500000},
	{"Bills", model.TypeExpense, "yellow", []string{"ค่าไฟ", "ค่าน้ำ", "ค่าเน็ต", "ค่าโทรศัพท์", "ค่าเช่าห้อง"}, 30000, 1200000},
	{"Entertainment", model.TypeExpense, "purple", []string{"Netflix", "Spotify", "ดูหนัง", "คอนเสิร์ต", "Steam"}, 12900, 350000},
	{"Health", model.TypeExpense, "red", []string{"ยา", "หาหมอ", "ฟิตเนส", "วิตามิน"}, 5000, 250000},
	{"Salary", model.TypeIncome, "green", []string{"เงินเดือน"}, 4500000, 4500000},
	{"Freelance", model.TypeIncome, "teal", []string{"งานออกแบบเว็บ", "งานแปล", "ค่าที่ปรึกษา"}, 300000, 2500000},
	{"Gift", model.TypeIncome, "indigo", []string{"อั่งเปา", "ของขวัญวันเกิด"}, 50000, 500000},
	{"Refund", model.TypeIncome, "cyan", []string{"เงินคืนบัตรเครดิต", "คืนสินค้า Shopee", "เพื่อนคืนเงิน"}, 5000, 150000},
	{"Resale", model.TypeIncome, "lime", []string{"ขายเสื้อผ้ามือสอง", "ขายหนังสือ", "ขายของใน Marketplace"}, 10000, 300000},
}

var details = []string{"กับเพื่อน", "จ่ายด้วยบัตร", "โอนผ่าน PromptPay", "ลดราคา 20%", "แบ่งจ่ายกับแฟน", "with team", "business trip", "reimbursable"}

// notebookSpec says how many random transactions a notebook gets and which
// categories they use. Salary is added on top for notebooks with withSalary.
type notebookSpec struct {
	name       string
	count      int
	expense    []string
	income     []string // empty: expenses only
	withSalary bool
}

type seeder struct {
	ctx          context.Context
	rng          *rand.Rand
	now          time.Time
	users        *service.UserService
	notebooks    *repository.NotebookRepository
	categories   *repository.CategoryRepository
	transactions *repository.TransactionRepository
}

func main() {
	reset := flag.Bool("reset", false, "delete the existing seed users and their data first")
	flag.Parse()

	cfg, err := config.Load()
	if err != nil {
		slog.Error("failed to load config", "error", err)
		return
	}
	ctx := context.Background()
	pool, err := pgxpool.New(ctx, cfg.DatabaseURL)
	if err != nil {
		slog.Error("failed to create db pool", "error", err)
		return
	}
	defer pool.Close()
	if err := pool.Ping(ctx); err != nil {
		slog.Error("failed to connect to db", "error", err)
		return
	}

	var existing int
	if err := pool.QueryRow(ctx, `SELECT count(*) FROM users WHERE email LIKE $1`, seedEmailPattern).Scan(&existing); err != nil {
		slog.Error("failed to check for seed users", "error", err)
		return
	}
	if existing > 0 {
		if !*reset {
			fmt.Println("seed users already exist; run `go run ./cmd/seed -reset` to delete them and seed again")
			return
		}
		if err := deleteSeedData(ctx, pool); err != nil {
			slog.Error("failed to delete old seed data", "error", err)
			return
		}
		fmt.Println("deleted old seed data")
	}

	s := &seeder{
		ctx:          ctx,
		rng:          rand.New(rand.NewPCG(2026, 10)),
		now:          time.Now().Truncate(time.Minute),
		users:        service.NewUserService(repository.NewUserRepository(pool)),
		notebooks:    repository.NewNotebookRepository(pool),
		categories:   repository.NewCategoryRepository(pool),
		transactions: repository.NewTransactionRepository(pool),
	}
	if err := s.seedAlice(); err != nil {
		slog.Error("failed to seed alice", "error", err)
		return
	}
	if err := s.seedBob(); err != nil {
		slog.Error("failed to seed bob", "error", err)
		return
	}
	if err := printSummary(ctx, pool); err != nil {
		slog.Error("failed to print summary", "error", err)
	}
}

// deleteSeedData hard-deletes everything owned by seed users. This is the one
// place that skips soft delete: it is a dev tool and only touches @seed.local users.
func deleteSeedData(ctx context.Context, pool *pgxpool.Pool) error {
	tx, err := pool.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx) // no-op after Commit

	const seedUsers = `SELECT id FROM users WHERE email LIKE $1`
	for _, q := range []string{
		`DELETE FROM transactions WHERE notebook_id IN (SELECT id FROM notebooks WHERE user_id IN (` + seedUsers + `))`,
		`DELETE FROM categories WHERE user_id IN (` + seedUsers + `)`,
		`DELETE FROM notebooks WHERE user_id IN (` + seedUsers + `)`,
		`DELETE FROM users WHERE email LIKE $1`,
	} {
		if _, err := tx.Exec(ctx, q, seedEmailPattern); err != nil {
			return err
		}
	}
	return tx.Commit(ctx)
}

// seedAlice is the main user: three active notebooks with ~970 transactions over a
// year, plus a deleted notebook, a deleted category and deleted transactions that
// must never show up.
func (s *seeder) seedAlice() error {
	u, err := s.users.Create(s.ctx, "Alice", "alice@seed.local", seedPassword)
	if err != nil {
		return err
	}
	cats, err := s.createCategories(u.ID, categorySpecs)
	if err != nil {
		return err
	}

	allExpense := []string{"Food", "Transport", "Shopping", "Bills", "Entertainment", "Health"}
	daily, err := s.fillNotebook(u.ID, cats, notebookSpec{"Daily", 618, allExpense, []string{"Freelance", "Refund", "Resale", "Gift"}, true})
	if err != nil {
		return err
	}
	travel, err := s.fillNotebook(u.ID, cats, notebookSpec{"Travel", 120, []string{"Food", "Transport", "Shopping", "Entertainment"}, nil, false})
	if err != nil {
		return err
	}
	business, err := s.fillNotebook(u.ID, cats, notebookSpec{"Business", 200, []string{"Food", "Transport", "Bills"}, []string{"Freelance"}, false})
	if err != nil {
		return err
	}

	// ties: 20 extra Daily entries at exactly the same time as an existing one
	// (tests the occurred_at DESC, id DESC tie-break), and 10 Travel entries at the
	// same minute as a Daily one (tests merge order across notebooks)
	for range 20 {
		twin := daily.inputs[s.rng.IntN(len(daily.inputs))]
		in := s.randomInput(cats, categoryByName("Food"))
		in.OccurredAt = twin.OccurredAt
		if _, err := s.transactions.Create(s.ctx, daily.id, model.SourceManual, in); err != nil {
			return err
		}
	}
	for range 10 {
		twin := daily.inputs[s.rng.IntN(len(daily.inputs))]
		in := s.randomInput(cats, categoryByName("Transport"))
		in.OccurredAt = twin.OccurredAt
		if _, err := s.transactions.Create(s.ctx, travel.id, model.SourceManual, in); err != nil {
			return err
		}
	}

	// deleted transactions inside active notebooks
	for _, nb := range []*filledNotebook{daily, business} {
		for range 8 {
			i := s.rng.IntN(len(nb.ids))
			if err := s.transactions.Delete(s.ctx, u.ID, nb.ids[i]); err != nil && !errors.Is(err, repository.ErrTransactionNotFound) {
				return err // ErrTransactionNotFound: picked one that was already deleted
			}
		}
	}

	// a deleted category that a few old transactions still point to
	old, err := s.categories.Create(s.ctx, u.ID, "Old category", model.TypeExpense, "stone")
	if err != nil {
		return err
	}
	for range 5 {
		in := s.randomInput(cats, categoryByName("Shopping"))
		in.CategoryID = &old.ID
		in.OccurredAt = s.randomTime(historyDays-90, historyDays) // 9 to 12 months ago
		if _, err := s.transactions.Create(s.ctx, daily.id, model.SourceManual, in); err != nil {
			return err
		}
	}
	if err := s.categories.Delete(s.ctx, u.ID, old.ID); err != nil {
		return err
	}

	// a deleted notebook with its own transactions
	oldNb, err := s.fillNotebook(u.ID, cats, notebookSpec{"Old notebook", 20, allExpense, nil, false})
	if err != nil {
		return err
	}
	return s.notebooks.Delete(s.ctx, u.ID, oldNb.id)
}

// seedBob is a small second user, for checking that one user can't see another's data.
func (s *seeder) seedBob() error {
	u, err := s.users.Create(s.ctx, "Bob", "bob@seed.local", seedPassword)
	if err != nil {
		return err
	}
	var specs []categorySpec
	for _, name := range []string{"Food", "Transport", "Salary"} {
		specs = append(specs, categoryByName(name))
	}
	cats, err := s.createCategories(u.ID, specs)
	if err != nil {
		return err
	}
	_, err = s.fillNotebook(u.ID, cats, notebookSpec{"Bob daily", 30, []string{"Food", "Transport"}, nil, false})
	return err
}

func (s *seeder) createCategories(userID uuid.UUID, specs []categorySpec) (map[string]uuid.UUID, error) {
	ids := map[string]uuid.UUID{}
	for _, spec := range specs {
		c, err := s.categories.Create(s.ctx, userID, spec.name, spec.typ, spec.color)
		if err != nil {
			return nil, err
		}
		ids[spec.name] = c.ID
	}
	return ids, nil
}

type filledNotebook struct {
	id     uuid.UUID
	ids    []uuid.UUID // transaction ids
	inputs []model.TransactionInput
}

// fillNotebook creates the notebook and spec.count random transactions in it:
// ~15% income when spec.income is set, plus a salary on the 25th of each month.
func (s *seeder) fillNotebook(userID uuid.UUID, cats map[string]uuid.UUID, spec notebookSpec) (*filledNotebook, error) {
	nb, err := s.notebooks.Create(s.ctx, userID, spec.name)
	if err != nil {
		return nil, err
	}
	var inputs []model.TransactionInput
	for range spec.count {
		names := spec.expense
		if len(spec.income) > 0 && s.rng.IntN(100) < 15 {
			names = spec.income
		}
		inputs = append(inputs, s.randomInput(cats, categoryByName(names[s.rng.IntN(len(names))])))
	}
	if spec.withSalary {
		inputs = append(inputs, s.salaries(cats)...)
	}

	out := &filledNotebook{id: nb.ID, inputs: inputs}
	for _, in := range inputs {
		t, err := s.transactions.Create(s.ctx, nb.ID, model.SourceManual, in)
		if err != nil {
			return nil, err
		}
		out.ids = append(out.ids, t.ID)
	}
	return out, nil
}

// randomInput makes one transaction of the category's type; ~10% have no category.
func (s *seeder) randomInput(cats map[string]uuid.UUID, spec categorySpec) model.TransactionInput {
	in := model.TransactionInput{
		Type:       spec.typ,
		Topic:      spec.topics[s.rng.IntN(len(spec.topics))],
		Amount:     spec.min + s.rng.Int64N(spec.max-spec.min+1)/100*100, // whole baht
		OccurredAt: s.randomTime(0, historyDays),
	}
	if id, ok := cats[spec.name]; ok && s.rng.IntN(100) >= 10 {
		in.CategoryID = &id
	}
	if s.rng.IntN(100) < 30 {
		d := details[s.rng.IntN(len(details))]
		in.Detail = &d
	}
	return in
}

// salaries is one salary on the 25th at 09:00 for each of the last 12 months (not in the future).
func (s *seeder) salaries(cats map[string]uuid.UUID) []model.TransactionInput {
	spec := categoryByName("Salary")
	id := cats["Salary"]
	var out []model.TransactionInput
	for m := range 12 {
		at := time.Date(s.now.Year(), s.now.Month()-time.Month(m), 25, 9, 0, 0, 0, time.Local)
		if at.After(s.now) {
			continue
		}
		out = append(out, model.TransactionInput{
			CategoryID: &id, Type: spec.typ, Topic: spec.topics[0], Amount: spec.max, OccurredAt: at,
		})
	}
	return out
}

// randomTime is a minute between 07:00 and 22:59 on a day minDaysAgo..maxDaysAgo-1 before today, never in the future.
func (s *seeder) randomTime(minDaysAgo, maxDaysAgo int) time.Time {
	day := s.now.AddDate(0, 0, -(minDaysAgo + s.rng.IntN(maxDaysAgo-minDaysAgo)))
	t := time.Date(day.Year(), day.Month(), day.Day(), 7+s.rng.IntN(16), s.rng.IntN(60), 0, 0, time.Local)
	if t.After(s.now) {
		t = t.AddDate(0, 0, -1)
	}
	return t
}

func categoryByName(name string) categorySpec {
	for _, c := range categorySpecs {
		if c.name == name {
			return c
		}
	}
	panic("unknown category " + name)
}

func printSummary(ctx context.Context, pool *pgxpool.Pool) error {
	rows, err := pool.Query(ctx, `
		SELECT u.email, n.name, n.is_delete,
			count(t.id) FILTER (WHERE NOT t.is_delete),
			count(t.id) FILTER (WHERE t.is_delete)
		FROM users u
		JOIN notebooks n ON n.user_id = u.id
		LEFT JOIN transactions t ON t.notebook_id = n.id
		WHERE u.email LIKE $1
		GROUP BY u.email, n.id, n.name, n.is_delete
		ORDER BY u.email, n.id`, seedEmailPattern)
	if err != nil {
		return err
	}
	defer rows.Close()

	fmt.Printf("\n%-18s %-14s %-11s %9s %10s\n", "user", "notebook", "nb deleted", "active tx", "deleted tx")
	for rows.Next() {
		var email, name string
		var nbDeleted bool
		var active, deleted int
		if err := rows.Scan(&email, &name, &nbDeleted, &active, &deleted); err != nil {
			return err
		}
		fmt.Printf("%-18s %-14s %-11t %9d %10d\n", email, name, nbDeleted, active, deleted)
	}
	if err := rows.Err(); err != nil {
		return err
	}
	fmt.Printf("\nlogin: alice@seed.local / %s (main), bob@seed.local / %s\n", seedPassword, seedPassword)
	return nil
}
