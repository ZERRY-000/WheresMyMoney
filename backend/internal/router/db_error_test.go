package router

import (
	"context"
	"errors"
	"mime/multipart"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/golang-jwt/jwt/v5"
	"github.com/google/uuid"
	"github.com/labstack/echo/v5"

	"wheresmymoney/internal/handler"
	appmw "wheresmymoney/internal/middleware"
	"wheresmymoney/internal/model"
	"wheresmymoney/internal/service"
)

// errDB stands for any unexpected database error. Its text must never reach the client.
var errDB = errors.New("dial tcp 10.0.0.1:5432: connection refused")

// The fake stores answer every call with err; with a nil err they succeed with zero values.

type fakeUsers struct{ err error }

func (f fakeUsers) GetByID(context.Context, uuid.UUID) (model.User, error) {
	return model.User{}, f.err
}
func (f fakeUsers) TokenVersion(context.Context, uuid.UUID) (int, bool, error) {
	return 0, f.err == nil, f.err
}
func (f fakeUsers) GetByEmail(context.Context, string) (model.User, error) {
	return model.User{}, f.err
}
func (f fakeUsers) PasswordHash(context.Context, uuid.UUID) (string, error) { return "", f.err }
func (f fakeUsers) SetPassword(context.Context, uuid.UUID, string) (model.User, error) {
	return model.User{}, f.err
}
func (f fakeUsers) Create(context.Context, string, string, string) (model.User, error) {
	return model.User{}, f.err
}
func (f fakeUsers) Update(context.Context, uuid.UUID, *string, *string) (model.User, error) {
	return model.User{}, f.err
}
func (f fakeUsers) Delete(context.Context, uuid.UUID) error { return f.err }

type fakeThrottle struct{ err error }

func (f fakeThrottle) Attempt(context.Context, string, time.Duration) (int, time.Duration, error) {
	return 1, time.Minute, f.err
}
func (f fakeThrottle) Clear(context.Context, string) error { return f.err }

type fakeNotebooks struct{ err error }

func (f fakeNotebooks) List(context.Context, uuid.UUID) ([]model.Notebook, error) {
	return nil, f.err
}
func (f fakeNotebooks) GetByID(context.Context, uuid.UUID, uuid.UUID) (model.Notebook, error) {
	return model.Notebook{}, f.err
}
func (f fakeNotebooks) Create(context.Context, uuid.UUID, string) (model.Notebook, error) {
	return model.Notebook{}, f.err
}
func (f fakeNotebooks) Update(context.Context, uuid.UUID, uuid.UUID, string) (model.Notebook, error) {
	return model.Notebook{}, f.err
}
func (f fakeNotebooks) Delete(context.Context, uuid.UUID, uuid.UUID) error { return f.err }

type fakeCategories struct{ err error }

func (f fakeCategories) List(context.Context, uuid.UUID, string) ([]model.Category, error) {
	return nil, f.err
}
func (f fakeCategories) GetByID(context.Context, uuid.UUID, uuid.UUID) (model.Category, error) {
	return model.Category{}, f.err
}
func (f fakeCategories) Create(context.Context, uuid.UUID, string, string, string) (model.Category, error) {
	return model.Category{}, f.err
}
func (f fakeCategories) Update(context.Context, uuid.UUID, uuid.UUID, string, string) (model.Category, error) {
	return model.Category{}, f.err
}
func (f fakeCategories) Delete(context.Context, uuid.UUID, uuid.UUID) error { return f.err }

// fakeTransactions also has activeErr, for the check ApplyChanges makes before it writes.
type fakeTransactions struct{ err, activeErr error }

func (f fakeTransactions) Search(context.Context, uuid.UUID, model.TransactionFilter) ([]model.Transaction, error) {
	return nil, f.err
}
func (f fakeTransactions) Export(context.Context, uuid.UUID, model.TransactionFilter) ([]model.TransactionExportRow, error) {
	return nil, f.err
}
func (f fakeTransactions) Summary(context.Context, uuid.UUID, model.TransactionFilter) (model.TransactionSummary, error) {
	return model.TransactionSummary{}, f.err
}
func (f fakeTransactions) ByCategory(context.Context, uuid.UUID, model.TransactionFilter) ([]model.CategoryTotal, error) {
	return nil, f.err
}
func (f fakeTransactions) ByPeriod(context.Context, uuid.UUID, model.TransactionFilter, string) ([]model.PeriodTotal, error) {
	return nil, f.err
}
func (f fakeTransactions) GetByID(context.Context, uuid.UUID, uuid.UUID) (model.Transaction, error) {
	return model.Transaction{}, f.err
}
func (f fakeTransactions) Create(context.Context, uuid.UUID, string, model.TransactionInput) (model.Transaction, error) {
	return model.Transaction{}, f.err
}
func (f fakeTransactions) CreateBatch(context.Context, uuid.UUID, string, []model.TransactionInput) ([]model.Transaction, error) {
	return nil, f.err
}
func (f fakeTransactions) Update(context.Context, uuid.UUID, uuid.UUID, model.TransactionInput) (model.Transaction, error) {
	return model.Transaction{}, f.err
}
func (f fakeTransactions) ActiveIDs(_ context.Context, _ uuid.UUID, ids []uuid.UUID) (map[uuid.UUID]bool, error) {
	active := map[uuid.UUID]bool{}
	for _, id := range ids {
		active[id] = true
	}
	return active, f.activeErr
}
func (f fakeTransactions) ApplyChanges(context.Context, uuid.UUID, model.TransactionChanges) (model.TransactionChangesResult, error) {
	return model.TransactionChangesResult{}, f.err
}
func (f fakeTransactions) Delete(context.Context, uuid.UUID, uuid.UUID) error { return f.err }

// stores says what fails: a nil error is a store that works.
type stores struct {
	checker, users, throttle, notebooks, categories, transactions, activeIDs error
}

// newStoreServer is the real router, middleware, handlers and services over the fake stores.
func newStoreServer(s stores) *echo.Echo {
	users := service.NewUserService(fakeUsers{s.users})
	auth := service.NewAuthService(users, fakeThrottle{s.throttle}, "test-secret")
	notebooks, categories := fakeNotebooks{s.notebooks}, fakeCategories{s.categories}
	return NewServer(
		handler.NewUserHandler(users),
		handler.NewAuthHandler(auth, true),
		handler.NewNotebookHandler(service.NewNotebookService(notebooks)),
		handler.NewCategoryHandler(service.NewCategoryService(categories)),
		handler.NewTransactionHandler(service.NewTransactionService(fakeTransactions{s.transactions, s.activeIDs}, notebooks, categories)),
		fakeUsers{s.checker}, "test-secret", []string{allowedOrigin}, "", nil)
}

// TestDBErrorIs500 sends a valid request to every route that uses the database while one
// store fails. The answer must be a plain 500: not a 4xx, and without the error's text.
func TestDBErrorIs500(t *testing.T) {
	const (
		id       = "0192f0c4-7a3e-7b8a-9c1d-2e3f4a5b6c7d"
		tx       = `{"type": "expense", "topic": "Lunch", "amount": 8500}`
		txCat    = `{"type": "expense", "topic": "Lunch", "amount": 8500, "category_id": "` + id + `"}`
		login    = `{"email": "alice@example.com", "password": "password123"}`
		category = `{"name": "Food", "type": "expense", "color": "orange"}`
		create   = `{"create": [{"notebook_id": "` + id + `", "type": "expense", "topic": "Lunch", "amount": 8500}]}`
		remove   = `{"delete": ["` + id + `"]}`
	)
	noChecker := stores{checker: errDB}
	noUsers := stores{users: errDB}
	noThrottle := stores{throttle: errDB}
	noNotebooks := stores{notebooks: errDB}
	noCategories := stores{categories: errDB}
	noTransactions := stores{transactions: errDB}

	testCases := []struct {
		name, method, path, body string
		broken                   stores
	}{
		{"token check", http.MethodGet, "/notebooks", "", noChecker},

		{"register", http.MethodPost, "/auth/register", `{"username": "Alice", "email": "alice@example.com", "password": "password123"}`, noUsers},
		{"login, attempt count", http.MethodPost, "/auth/login", login, noThrottle},
		{"login, user lookup", http.MethodPost, "/auth/login", login, noUsers},
		{"get me", http.MethodGet, "/users/me", "", noUsers},
		{"update me", http.MethodPut, "/users/me", `{"username": "Alice"}`, noUsers},
		{"delete me", http.MethodDelete, "/users/me", "", noUsers},
		{"change password", http.MethodPut, "/users/me/password", `{"new_password": "password123"}`, noUsers},

		{"list notebooks", http.MethodGet, "/notebooks", "", noNotebooks},
		{"create notebook", http.MethodPost, "/notebooks", `{"name": "Daily"}`, noNotebooks},
		{"get notebook", http.MethodGet, "/notebooks/" + id, "", noNotebooks},
		{"update notebook", http.MethodPut, "/notebooks/" + id, `{"name": "Daily"}`, noNotebooks},
		{"delete notebook", http.MethodDelete, "/notebooks/" + id, "", noNotebooks},

		{"list categories", http.MethodGet, "/categories", "", noCategories},
		{"create category", http.MethodPost, "/categories", category, noCategories},
		{"get category", http.MethodGet, "/categories/" + id, "", noCategories},
		{"update category", http.MethodPut, "/categories/" + id, category, noCategories},
		{"delete category", http.MethodDelete, "/categories/" + id, "", noCategories},

		{"create, notebook check", http.MethodPost, "/notebooks/" + id + "/transactions", tx, noNotebooks},
		{"create, category check", http.MethodPost, "/notebooks/" + id + "/transactions", txCat, noCategories},
		{"create, insert", http.MethodPost, "/notebooks/" + id + "/transactions", tx, noTransactions},
		{"batch, notebook check", http.MethodPost, "/notebooks/" + id + "/transactions/batch", `{"items": [` + tx + `]}`, noNotebooks},
		{"batch, category check", http.MethodPost, "/notebooks/" + id + "/transactions/batch", `{"items": [` + txCat + `]}`, noCategories},
		{"batch, insert", http.MethodPost, "/notebooks/" + id + "/transactions/batch", `{"items": [` + tx + `]}`, noTransactions},
		{"changes, notebook check", http.MethodPost, "/transactions/changes", create, noNotebooks},
		{"changes, id check", http.MethodPost, "/transactions/changes", remove, stores{activeIDs: errDB}},
		{"changes, save", http.MethodPost, "/transactions/changes", remove, noTransactions},

		{"list, notebook check", http.MethodGet, "/transactions?notebook_id=" + id, "", noNotebooks},
		{"list", http.MethodGet, "/transactions", "", noTransactions},
		{"summary", http.MethodGet, "/transactions/summary", "", noTransactions},
		{"summary by category", http.MethodGet, "/transactions/summary/categories", "", noTransactions},
		{"summary by period", http.MethodGet, "/transactions/summary/periods?unit=month", "", noTransactions},
		{"export csv", http.MethodGet, "/transactions/export?format=csv", "", noTransactions},
		{"export xlsx", http.MethodGet, "/transactions/export?format=xlsx", "", noTransactions},
		{"get transaction", http.MethodGet, "/transactions/" + id, "", noTransactions},
		{"update, category check", http.MethodPut, "/transactions/" + id, txCat, noCategories},
		{"update transaction", http.MethodPut, "/transactions/" + id, tx, noTransactions},
		{"delete transaction", http.MethodDelete, "/transactions/" + id, "", noTransactions},
	}
	for _, testCase := range testCases {
		t.Run(testCase.name, func(t *testing.T) {
			request := httptest.NewRequest(testCase.method, testCase.path, strings.NewReader(testCase.body))
			request.Header.Set(echo.HeaderContentType, echo.MIMEApplicationJSON)
			checkDBError(t, testCase.broken, request)
		})
	}
}

// The import reads the notebook, then the categories, before it reads any row.
func TestImportDBErrorIs500(t *testing.T) {
	for name, broken := range map[string]stores{
		"notebook check": {notebooks: errDB},
		"categories":     {categories: errDB},
	} {
		t.Run(name, func(t *testing.T) {
			var body strings.Builder
			form := multipart.NewWriter(&body)
			part, err := form.CreateFormFile("file", "rows.csv")
			if err != nil {
				t.Fatal(err)
			}
			if _, err := part.Write([]byte("Date,Type,Topic,Amount\n2026-01-01,expense,Lunch,85\n")); err != nil {
				t.Fatal(err)
			}
			if err := form.Close(); err != nil {
				t.Fatal(err)
			}
			request := httptest.NewRequest(http.MethodPost, "/notebooks/0192f0c4-7a3e-7b8a-9c1d-2e3f4a5b6c7d/transactions/import", strings.NewReader(body.String()))
			request.Header.Set(echo.HeaderContentType, form.FormDataContentType())
			checkDBError(t, broken, request)
		})
	}
}

// checkDBError sends request with a valid token to a server with the broken stores, and
// expects a 500 with the generic message and no login cookie.
func checkDBError(t *testing.T, broken stores, request *http.Request) {
	t.Helper()
	token, err := jwt.NewWithClaims(jwt.SigningMethodHS256, appmw.TokenClaims{
		RegisteredClaims: jwt.RegisteredClaims{
			Subject:   uuid.NewString(),
			ExpiresAt: jwt.NewNumericDate(time.Now().Add(time.Hour)),
		},
	}).SignedString([]byte("test-secret"))
	if err != nil {
		t.Fatal(err)
	}
	request.Header.Set(echo.HeaderAuthorization, "Bearer "+token)
	recorder := httptest.NewRecorder()
	newStoreServer(broken).ServeHTTP(recorder, request)

	if recorder.Code != http.StatusInternalServerError {
		t.Fatalf("status = %d, want 500; body: %s", recorder.Code, recorder.Body)
	}
	if body := recorder.Body.String(); strings.Contains(body, errDB.Error()) || !strings.Contains(body, "Internal Server Error") {
		t.Errorf("body = %s, want only the generic message", body)
	}
	if cookies := recorder.Result().Cookies(); len(cookies) > 0 {
		t.Errorf("cookies = %v, want none", cookies)
	}
}
