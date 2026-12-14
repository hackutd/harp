# Settings Pattern Reference

Settings are key-value pairs in the `settings` table with JSONB values. All settings code lives in `SettingsStore` / `Settings` interface — never in resource-specific stores.

Every setting belongs to a hackathon (`settings.hackathon_id`): the one the call's context is pinned to (`HackathonMiddleware` pins every `/v1` request with `store.WithHackathon`), else the current one. Go through the helpers below and never write raw SQL against `settings`, so the hackathon is never forgotten.

## Migration

```sql
-- Up: hackathon_id defaults to the current hackathon
INSERT INTO settings (key, value) VALUES ('my_setting', 'true'::jsonb)
ON CONFLICT (hackathon_id, key) DO NOTHING;

-- Down
DELETE FROM settings WHERE key = 'my_setting';
```

## Store (`internal/store/settings.go`)

Define a constant — never hardcode key strings:

```go
const SettingsKeyMySetting = "my_setting"
```

### Getter and setter

Use the cached helpers, which apply the default when the row is missing:

```go
func (s *SettingsStore) GetMySettingEnabled(ctx context.Context) (bool, error) {
    return s.getBoolSetting(ctx, SettingsKeyMySetting, true)
}

func (s *SettingsStore) SetMySettingEnabled(ctx context.Context, enabled bool) error {
    return s.setSetting(ctx, SettingsKeyMySetting, enabled)
}
```

`getStringSetting` and `getCachedRaw` (raw JSON plus whether a row exists) cover other shapes; `setSetting` JSON-encodes any value and drops it from the cache.

### Inside a transaction

- `readSetting(ctx, tx, key, forUpdate)`: raw JSON or `sql.ErrNoRows`; `forUpdate` locks the row.
- `writeSetting(ctx, tx, key, json)`: upserts JSON text. Invalidate the key if it is cached.
- `lockSetting(ctx, tx, key, initial)`: creates the row if missing, then reads it locked.

## Interface (`internal/store/storage.go`)

```go
Settings interface {
    GetMySettingEnabled(ctx context.Context) (bool, error)
    SetMySettingEnabled(ctx context.Context, enabled bool) error
}
```

## Mock (`internal/store/storemock/`)

Run `task gen-mocks` to regenerate `MockSettingsStore`. In tests the context comes first: `mockSettings.On("GetMySettingEnabled", mock.Anything).Return(true, nil)`.

## Handlers (`cmd/api/settings.go`)

Payload, response structs, and handlers all live in `settings.go`.

```go
type SetMySettingPayload struct {
    Enabled bool `json:"enabled"`
}

type MySettingResponse struct {
    Enabled bool `json:"enabled"`
}
```

Setter handlers use `readJSON` with a payload struct — never query params. Swagger `@Tags` is `superadmin/settings`. Response can type-convert from payload: `MySettingResponse(req)`.

## Settings-Gated Middleware (`cmd/api/middlewares.go`)

```go
func (app *application) MySettingMiddleware(next http.Handler) http.Handler {
    return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
        user := getUserFromContext(r.Context())
        if user == nil {
            app.unauthorizedErrorResponse(w, r, fmt.Errorf("user not in context"))
            return
        }
        if user.Role == store.RoleSuperAdmin {
            next.ServeHTTP(w, r)
            return
        }
        enabled, err := app.store.Settings.GetMySettingEnabled(r.Context())
        if err != nil {
            app.internalServerError(w, r, err)
            return
        }
        if !enabled {
            app.forbiddenResponse(w, r, fmt.Errorf("feature is currently disabled"))
            return
        }
        next.ServeHTTP(w, r)
    })
}
```

Wire with `r.Group` + `r.Use` in `api.go`.

## Middleware Test Coverage

| Case | Expected |
|------|----------|
| No user in context | 401 |
| Disabled + non-super-admin | 403 |
| Enabled + non-super-admin | 200 |
| Super admin + disabled | 200 (bypass) |
| Store error | 500 |
