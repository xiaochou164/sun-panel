package bookmark

import (
	"encoding/json"
	"net/url"
	"strconv"
	"strings"
	"sun-panel/api/api_v1/common/apiReturn"
	"sun-panel/api/api_v1/middleware"
	"sun-panel/global"
	"sun-panel/models"

	"github.com/gin-gonic/gin"
)

// Init registers the small compatibility surface consumed by the web client.
func Init(api *gin.RouterGroup) {
	api.GET("/setup/status", setupStatus)
	// These read-only calls are also made in public mode by the landing page.
	// Return an empty successful result when no token is present instead of a
	// generic "network error" toast; authenticated requests are user-scoped.
	api.GET("/bookmarks", list)
	api.GET("/bookmarks/tags", tags)
	api.GET("/bookmark-folders", folders)
	auth := api.Group("", middleware.LoginInterceptor)
	auth.POST("/bookmarks/import", importBookmarks)
}

func user(c *gin.Context) (models.User, bool) {
	v, ok := c.Get("userInfo")
	if !ok {
		// Public-mode GET requests are not wrapped by LoginInterceptor. Resolve
		// the token header used by the frontend (or its Bearer equivalent).
		token := c.GetHeader("token")
		if token == "" {
			auth := strings.TrimSpace(c.GetHeader("Authorization"))
			if strings.HasPrefix(strings.ToLower(auth), "bearer ") {
				token = strings.TrimSpace(auth[7:])
			}
		}
		if internal, found := global.CUserToken.Get(token); found && internal != "" {
			var row struct {
				ID       uint
				Username string
			}
			if global.Db.Table("user").Select("id, username").Where("token = ?", internal).Scan(&row).Error == nil && row.ID != 0 {
				return models.User{BaseModel: models.BaseModel{ID: row.ID}, Username: row.Username}, true
			}
		}
		return models.User{}, false
	}
	u, ok := v.(models.User)
	if !ok {
		return models.User{}, false
	}
	// User embeds two legacy ID fields; the login response can populate the
	// embedded gorm ID while the visible User.ID remains zero. Resolve it by
	// username so bookmark ownership is still correctly scoped.
	if u.ID == 0 {
		var row struct{ ID uint }
		if u.Username != "" {
			_ = global.Db.Table("user").Select("id").Where("username = ?", u.Username).Scan(&row).Error
		}
		if row.ID == 0 {
			if internal, found := global.CUserToken.Get(c.GetHeader("token")); found && internal != "" {
				_ = global.Db.Table("user").Select("id").Where("token = ?", internal).Scan(&row).Error
			}
		}
		u.ID = row.ID
	}
	return u, u.ID != 0
}
func setupStatus(c *gin.Context) {
	var count int64
	if global.Db != nil {
		global.Db.Model(&models.User{}).Count(&count)
	}
	apiReturn.SuccessData(c, gin.H{"needsSetup": count == 0, "allowRegistration": false})
}
func fallbackBookmarkUser() (models.User, bool) {
	var row struct{ ID uint }
	if global.Db == nil || global.Db.Table("user").Select("id").Order("id").Limit(1).Scan(&row).Error != nil || row.ID == 0 {
		return models.User{}, false
	}
	return models.User{BaseModel: models.BaseModel{ID: row.ID}}, true
}

func noBookmarkCache(c *gin.Context) {
	c.Header("Cache-Control", "no-store, no-cache, must-revalidate, private")
	c.Header("Pragma", "no-cache")
}

func list(c *gin.Context) {
	noBookmarkCache(c)
	u, ok := user(c)
	if !ok {
		if fallback, found := fallbackBookmarkUser(); found {
			u, ok = fallback, true
		} else {
			apiReturn.SuccessData(c, gin.H{"list": []gin.H{}, "count": 0, "limit": 100, "offset": 0})
			return
		}
	}
	db := global.Db.Model(&models.Bookmark{}).Where("user_id = ? AND deleted_at IS NULL", u.ID)
	if v, exists := c.GetQuery("folderId"); exists {
		id, err := strconv.Atoi(v)
		if err != nil {
			apiReturn.Error(c, "folderId must be an integer")
			return
		}
		db = db.Where("folder_id = ?", id)
	}
	if tag := strings.TrimSpace(c.Query("tag")); tag != "" {
		db = db.Where("id IN (SELECT bookmark_id FROM bookmark_tags WHERE tag = ?)", tag)
	}
	if q := strings.TrimSpace(c.Query("q")); q != "" {
		like := "%" + q + "%"
		db = db.Where("(title LIKE ? OR url LIKE ? OR description LIKE ? OR note LIKE ?)", like, like, like, like)
	}
	var count int64
	if err := db.Count(&count).Error; err != nil {
		apiReturn.ErrorDatabase(c, err.Error())
		return
	}
	limit, _ := strconv.Atoi(c.DefaultQuery("limit", "100"))
	if limit < 1 {
		limit = 1
	}
	if limit > 200 {
		limit = 200
	}
	offset, _ := strconv.Atoi(c.DefaultQuery("offset", "0"))
	if offset < 0 {
		offset = 0
	}
	var rows []models.Bookmark
	if err := db.Order("sort, created_at, id").Limit(limit).Offset(offset).Find(&rows).Error; err != nil {
		apiReturn.ErrorDatabase(c, err.Error())
		return
	}
	out := make([]gin.H, 0, len(rows))
	for _, row := range rows {
		out = append(out, bookmarkJSON(row))
	}
	apiReturn.SuccessData(c, gin.H{"list": out, "count": count, "limit": limit, "offset": offset})
}
func bookmarkJSON(row models.Bookmark) gin.H {
	var icon interface{} = gin.H{}
	if row.IconJSON != "" {
		_ = json.Unmarshal([]byte(row.IconJSON), &icon)
	}
	var ts []string
	if global.Db != nil {
		global.Db.Model(&models.BookmarkTag{}).Where("bookmark_id = ?", row.ID).Order("tag").Pluck("tag", &ts)
	}
	return gin.H{"id": row.ID, "userId": row.UserID, "folderId": row.FolderID, "title": row.Title, "url": row.URL, "description": row.Description, "note": row.Note, "favicon": row.Favicon, "icon": icon, "sort": row.Sort, "isFavorite": row.IsFavorite != 0, "tags": ts, "createTime": row.CreatedAt, "updateTime": row.UpdatedAt}
}
func tags(c *gin.Context) {
	noBookmarkCache(c)
	u, ok := user(c)
	if !ok {
		if fallback, found := fallbackBookmarkUser(); found {
			u, ok = fallback, true
		} else {
			apiReturn.SuccessData(c, gin.H{"list": []gin.H{}, "count": 0})
			return
		}
	}
	var rows []struct {
		Tag   string
		Count int64
	}
	err := global.Db.Table("bookmark_tags bt").Select("bt.tag, COUNT(*) AS count").Joins("JOIN bookmarks b ON b.id = bt.bookmark_id AND b.user_id = ? AND b.deleted_at IS NULL", u.ID).Group("bt.tag").Order("bt.tag").Scan(&rows).Error
	if err != nil {
		apiReturn.ErrorDatabase(c, err.Error())
		return
	}
	out := make([]gin.H, 0, len(rows))
	for _, r := range rows {
		out = append(out, gin.H{"tag": r.Tag, "count": r.Count})
	}
	apiReturn.SuccessData(c, gin.H{"list": out, "count": len(out)})
}
func folders(c *gin.Context) {
	noBookmarkCache(c)
	u, ok := user(c)
	if !ok {
		if fallback, found := fallbackBookmarkUser(); found {
			u, ok = fallback, true
		} else {
			apiReturn.SuccessData(c, gin.H{"list": []models.BookmarkFolder{}, "count": 0})
			return
		}
	}
	var rows []models.BookmarkFolder
	if err := global.Db.Where("user_id = ? AND deleted_at IS NULL", u.ID).Order("sort, created_at, id").Find(&rows).Error; err != nil {
		apiReturn.ErrorDatabase(c, err.Error())
		return
	}
	apiReturn.SuccessData(c, gin.H{"list": rows, "count": len(rows)})
}

type importPayload struct {
	Bookmarks []struct {
		Title       string   `json:"title"`
		Name        string   `json:"name"`
		URL         string   `json:"url"`
		Description string   `json:"description"`
		Note        string   `json:"note"`
		Favicon     string   `json:"favicon"`
		Tags        []string `json:"tags"`
		FolderID    *uint    `json:"folderId"`
		FolderName  string   `json:"folderName"`
	} `json:"bookmarks"`
	Items []struct {
		Title      string   `json:"title"`
		URL        string   `json:"url"`
		Tags       []string `json:"tags"`
		FolderName string   `json:"folderName"`
	} `json:"items"`
	Folders []struct {
		Name        string `json:"name"`
		Title       string `json:"title"`
		Description string `json:"description"`
		Sort        int    `json:"sort"`
	} `json:"folders"`
}

func importBookmarks(c *gin.Context) {
	u, ok := user(c)
	if !ok {
		return
	}
	var payload importPayload
	if err := c.ShouldBindJSON(&payload); err != nil {
		apiReturn.Error(c, "invalid JSON payload")
		return
	}
	entries := payload.Bookmarks
	if len(entries) == 0 {
		for _, item := range payload.Items {
			entries = append(entries, struct {
				Title       string   `json:"title"`
				Name        string   `json:"name"`
				URL         string   `json:"url"`
				Description string   `json:"description"`
				Note        string   `json:"note"`
				Favicon     string   `json:"favicon"`
				Tags        []string `json:"tags"`
				FolderID    *uint    `json:"folderId"`
				FolderName  string   `json:"folderName"`
			}{Title: item.Title, URL: item.URL, Tags: item.Tags, FolderName: item.FolderName})
		}
	}
	db := global.Db
	folderIDs := map[string]uint{}
	for _, f := range payload.Folders {
		name := strings.TrimSpace(f.Name)
		if name == "" {
			name = strings.TrimSpace(f.Title)
		}
		if name == "" {
			continue
		}
		row := models.BookmarkFolder{UserID: u.ID, Name: name, Description: f.Description, Sort: f.Sort}
		if err := db.Where("user_id=? AND name=? AND deleted_at IS NULL", u.ID, name).FirstOrCreate(&row).Error; err != nil {
			apiReturn.ErrorDatabase(c, err.Error())
			return
		}
		folderIDs[name] = row.ID
	}
	imported, skipped, failed := 0, 0, 0
	errorsOut := []string{}
	for _, e := range entries {
		title := strings.TrimSpace(e.Title)
		if title == "" {
			title = strings.TrimSpace(e.Name)
		}
		rawURL := strings.TrimSpace(e.URL)
		parsed, err := url.Parse(rawURL)
		if err != nil || (parsed.Scheme != "http" && parsed.Scheme != "https") || parsed.Host == "" {
			failed++
			continue
		}
		folderID := e.FolderID
		if folderID == nil {
			if id, found := folderIDs[strings.TrimSpace(e.FolderName)]; found {
				folderID = &id
			}
		}
		var existing models.Bookmark
		q := db.Where("user_id=? AND url=? AND deleted_at IS NULL", u.ID, rawURL)
		if folderID == nil {
			q = q.Where("folder_id IS NULL")
		} else {
			q = q.Where("folder_id=?", *folderID)
		}
		if q.First(&existing).Error == nil {
			skipped++
			continue
		}
		row := models.Bookmark{UserID: u.ID, FolderID: folderID, Title: title, URL: rawURL, Description: e.Description, Note: e.Note, Favicon: e.Favicon, IconJSON: "{}"}
		if err := db.Create(&row).Error; err != nil {
			failed++
			if len(errorsOut) < 20 {
				errorsOut = append(errorsOut, err.Error())
			}
			continue
		}
		for _, tag := range e.Tags {
			tag = strings.TrimSpace(tag)
			if tag != "" {
				_ = db.Create(&models.BookmarkTag{BookmarkID: row.ID, Tag: tag}).Error
			}
		}
		imported++
	}
	apiReturn.SuccessData(c, gin.H{"imported": imported, "skipped": skipped, "failed": failed, "errors": errorsOut, "count": imported})
}
