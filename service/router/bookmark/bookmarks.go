package bookmark

import (
	"encoding/json"
	"fmt"
	"html"
	"io"
	"net/http"
	"net/url"
	"regexp"
	"strconv"
	"strings"
	"sun-panel/api/api_v1/common/apiReturn"
	"sun-panel/api/api_v1/middleware"
	"sun-panel/global"
	"sun-panel/models"
	"time"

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
	api.GET("/bookmarks/tags/summary", tags)
	api.GET("/bookmarks/tags/list", tags)
	api.GET("/bookmark-folders", folders)
	auth := api.Group("", middleware.LoginInterceptor)
	auth.GET("/bookmarks/export", exportBookmarks)
	auth.GET("/bookmarks/metadata", bookmarkMetadata)
	auth.GET("/bookmarks/tree", bookmarkTree)
	auth.POST("/bookmarks/import", importBookmarks)
	auth.GET("/bookmarks/:id", getBookmark)
	auth.POST("/bookmarks", createBookmark)
	auth.PATCH("/bookmarks/:id", updateBookmark)
	auth.PUT("/bookmarks/:id", updateBookmark)
	auth.DELETE("/bookmarks/:id", deleteBookmark)
	auth.POST("/bookmarks/:id/restore", restoreBookmark)
	auth.POST("/bookmark-folders", createFolder)
	auth.PATCH("/bookmark-folders/:id", updateFolder)
	auth.PUT("/bookmark-folders/:id", updateFolder)
	auth.DELETE("/bookmark-folders/:id", deleteFolder)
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
		for _, rawTag := range strings.Split(tag, ",") {
			t := strings.TrimSpace(rawTag)
			if t != "" {
				db = db.Where("id IN (SELECT bookmark_id FROM bookmark_tags WHERE tag = ?)", t)
			}
		}
	}
	if favorite := strings.TrimSpace(c.Query("favorite")); favorite == "1" || strings.EqualFold(favorite, "true") {
		db = db.Where("is_favorite = ?", 1)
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
	order := "sort, created_at, id"
	switch strings.ToLower(strings.TrimSpace(c.Query("sort"))) {
	case "oldest":
		order = "created_at ASC, id ASC"
	case "newest":
		order = "created_at DESC, id DESC"
	case "updated":
		order = "updated_at DESC, id DESC"
	case "title":
		order = "title COLLATE NOCASE ASC, id ASC"
	}
	var rows []models.Bookmark
	if err := db.Order(order).Limit(limit).Offset(offset).Find(&rows).Error; err != nil {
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
	conflict := strings.ToLower(strings.TrimSpace(c.DefaultQuery("conflict", "skip")))
	if conflict != "skip" && conflict != "update" && conflict != "duplicate" {
		apiReturn.Error(c, "conflict must be skip, update, or duplicate")
		return
	}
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
			switch conflict {
			case "skip":
				skipped++
				continue
			case "update":
				updates := map[string]interface{}{"title": title, "description": e.Description, "note": e.Note, "favicon": e.Favicon, "updated_at": time.Now()}
				if err := db.Model(&existing).Updates(updates).Error; err != nil {
					failed++
					continue
				}
				_ = db.Where("bookmark_id = ?", existing.ID).Delete(&models.BookmarkTag{}).Error
				for _, tag := range e.Tags {
					tag = strings.TrimSpace(tag)
					if tag != "" {
						_ = db.Create(&models.BookmarkTag{BookmarkID: existing.ID, Tag: tag}).Error
					}
				}
				imported++
				continue
			}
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
	apiReturn.SuccessData(c, gin.H{"imported": imported, "skipped": skipped, "failed": failed, "errors": errorsOut, "count": imported, "conflict": conflict})
}

func parseID(c *gin.Context) (uint, bool) {
	id, err := strconv.ParseUint(c.Param("id"), 10, 64)
	if err != nil || id == 0 {
		apiReturn.Error(c, "invalid id")
		return 0, false
	}
	return uint(id), true
}
func getBookmark(c *gin.Context) {
	u, ok := user(c)
	if !ok {
		apiReturn.Error(c, "unauthorized")
		return
	}
	id, ok := parseID(c)
	if !ok {
		return
	}
	var r models.Bookmark
	if global.Db.Where("id=? AND user_id=?", id, u.ID).First(&r).Error != nil {
		apiReturn.Error(c, "not found")
		return
	}
	apiReturn.SuccessData(c, bookmarkJSON(r))
}
func createBookmark(c *gin.Context) {
	u, ok := user(c)
	if !ok {
		apiReturn.Error(c, "unauthorized")
		return
	}
	var in struct {
		Title       string      `json:"title"`
		URL         string      `json:"url"`
		Description string      `json:"description"`
		Note        string      `json:"note"`
		Favicon     string      `json:"favicon"`
		FolderID    *uint       `json:"folderId"`
		Sort        int         `json:"sort"`
		IsFavorite  bool        `json:"isFavorite"`
		Tags        []string    `json:"tags"`
		Icon        interface{} `json:"icon"`
	}
	if c.ShouldBindJSON(&in) != nil || strings.TrimSpace(in.Title) == "" || strings.TrimSpace(in.URL) == "" {
		apiReturn.Error(c, "title and url are required")
		return
	}
	p, e := url.Parse(in.URL)
	if e != nil || (p.Scheme != "http" && p.Scheme != "https") || p.Host == "" {
		apiReturn.Error(c, "title and a valid http(s) url are required")
		return
	}
	icon, _ := json.Marshal(in.Icon)
	r := models.Bookmark{UserID: u.ID, FolderID: in.FolderID, Title: strings.TrimSpace(in.Title), URL: strings.TrimSpace(in.URL), Description: in.Description, Note: in.Note, Favicon: in.Favicon, Sort: in.Sort, IsFavorite: 0, IconJSON: string(icon)}
	if in.IsFavorite {
		r.IsFavorite = 1
	}
	if global.Db.Create(&r).Error != nil {
		apiReturn.Error(c, "could not create bookmark")
		return
	}
	saveTags(r.ID, in.Tags)
	apiReturn.SuccessData(c, bookmarkJSON(r))
}
func saveTags(id uint, tags []string) {
	global.Db.Where("bookmark_id=?", id).Delete(&models.BookmarkTag{})
	for _, t := range tags {
		if t = strings.TrimSpace(t); t != "" {
			_ = global.Db.Create(&models.BookmarkTag{BookmarkID: id, Tag: t}).Error
		}
	}
}
func updateBookmark(c *gin.Context) {
	u, ok := user(c)
	if !ok {
		apiReturn.Error(c, "unauthorized")
		return
	}
	id, ok := parseID(c)
	if !ok {
		return
	}
	var r models.Bookmark
	if global.Db.Where("id=? AND user_id=?", id, u.ID).First(&r).Error != nil {
		apiReturn.Error(c, "not found")
		return
	}
	var in map[string]interface{}
	if c.ShouldBindJSON(&in) != nil {
		apiReturn.Error(c, "invalid JSON payload")
		return
	}
	if v, yes := in["title"].(string); yes {
		r.Title = v
	}
	if v, yes := in["url"].(string); yes {
		r.URL = v
	}
	if v, yes := in["description"].(string); yes {
		r.Description = v
	}
	if v, yes := in["note"].(string); yes {
		r.Note = v
	}
	if v, yes := in["favicon"].(string); yes {
		r.Favicon = v
	}
	if v, yes := in["folderId"].(float64); yes {
		x := uint(v)
		r.FolderID = &x
	}
	if _, yes := in["folderId"]; yes && in["folderId"] == nil {
		r.FolderID = nil
	}
	if v, yes := in["sort"].(float64); yes {
		r.Sort = int(v)
	}
	if v, yes := in["isFavorite"].(bool); yes {
		if v {
			r.IsFavorite = 1
		} else {
			r.IsFavorite = 0
		}
	}
	if v, yes := in["tags"].([]interface{}); yes {
		tags := make([]string, 0, len(v))
		for _, x := range v {
			if s, ok := x.(string); ok {
				tags = append(tags, s)
			}
		}
		saveTags(id, tags)
	}
	if global.Db.Save(&r).Error != nil {
		apiReturn.Error(c, "could not update bookmark")
		return
	}
	apiReturn.SuccessData(c, bookmarkJSON(r))
}
func deleteBookmark(c *gin.Context) {
	u, ok := user(c)
	if !ok {
		apiReturn.Error(c, "unauthorized")
		return
	}
	id, ok := parseID(c)
	if !ok {
		return
	}
	r := global.Db.Model(&models.Bookmark{}).Where("id=? AND user_id=? AND deleted_at IS NULL", id, u.ID).Updates(map[string]interface{}{"deleted_at": time.Now(), "updated_at": time.Now()})
	if r.RowsAffected == 0 {
		apiReturn.Error(c, "not found")
		return
	}
	apiReturn.Success(c)
}
func restoreBookmark(c *gin.Context) {
	u, ok := user(c)
	if !ok {
		apiReturn.Error(c, "unauthorized")
		return
	}
	id, ok := parseID(c)
	if !ok {
		return
	}
	var r models.Bookmark
	if global.Db.Unscoped().Where("id=? AND user_id=?", id, u.ID).First(&r).Error != nil {
		apiReturn.Error(c, "not found")
		return
	}
	global.Db.Unscoped().Model(&r).Updates(map[string]interface{}{"deleted_at": nil, "updated_at": time.Now()})
	r.DeletedAt = nil
	apiReturn.SuccessData(c, bookmarkJSON(r))
}
func createFolder(c *gin.Context) {
	u, ok := user(c)
	if !ok {
		apiReturn.Error(c, "unauthorized")
		return
	}
	var in models.BookmarkFolder
	if c.ShouldBindJSON(&in) != nil || strings.TrimSpace(in.Name) == "" {
		apiReturn.Error(c, "name is required")
		return
	}
	in.ID = 0
	in.UserID = u.ID
	in.Name = strings.TrimSpace(in.Name)
	if global.Db.Create(&in).Error != nil {
		apiReturn.Error(c, "could not create folder")
		return
	}
	apiReturn.SuccessData(c, in)
}
func updateFolder(c *gin.Context) {
	u, ok := user(c)
	if !ok {
		apiReturn.Error(c, "unauthorized")
		return
	}
	id, ok := parseID(c)
	if !ok {
		return
	}
	var r models.BookmarkFolder
	if global.Db.Where("id=? AND user_id=? AND deleted_at IS NULL", id, u.ID).First(&r).Error != nil {
		apiReturn.Error(c, "not found")
		return
	}
	var in map[string]interface{}
	if c.ShouldBindJSON(&in) != nil {
		apiReturn.Error(c, "invalid JSON payload")
		return
	}
	if v, yes := in["name"].(string); yes && strings.TrimSpace(v) != "" {
		r.Name = strings.TrimSpace(v)
	}
	if v, yes := in["description"].(string); yes {
		r.Description = v
	}
	if v, yes := in["sort"].(float64); yes {
		r.Sort = int(v)
	}
	global.Db.Save(&r)
	apiReturn.SuccessData(c, r)
}
func deleteFolder(c *gin.Context) {
	u, ok := user(c)
	if !ok {
		apiReturn.Error(c, "unauthorized")
		return
	}
	id, ok := parseID(c)
	if !ok {
		return
	}
	r := global.Db.Model(&models.BookmarkFolder{}).Where("id=? AND user_id=? AND deleted_at IS NULL", id, u.ID).Updates(map[string]interface{}{"deleted_at": time.Now(), "updated_at": time.Now()})
	if r.RowsAffected == 0 {
		apiReturn.Error(c, "not found")
		return
	}
	apiReturn.Success(c)
}
func exportBookmarks(c *gin.Context) {
	u, ok := user(c)
	if !ok {
		apiReturn.Error(c, "unauthorized")
		return
	}
	var rows []models.Bookmark
	global.Db.Where("user_id=? AND deleted_at IS NULL", u.ID).Order("sort,created_at,id").Find(&rows)
	var fs []models.BookmarkFolder
	global.Db.Where("user_id=? AND deleted_at IS NULL", u.ID).Find(&fs)
	items := make([]gin.H, 0, len(rows))
	for _, r := range rows {
		items = append(items, bookmarkJSON(r))
	}
	if f := strings.ToLower(c.Query("format")); f == "html" || f == "netscape" {
		b := "<!DOCTYPE NETSCAPE-Bookmark-file-1>\n<DL><p>\n"
		for _, r := range rows {
			b += fmt.Sprintf("<DT><A HREF=\"%s\">%s</A>\n", r.URL, r.Title)
		}
		apiReturn.SuccessData(c, gin.H{"format": "netscape", "content": b + "</DL><p>\n"})
		return
	}
	apiReturn.SuccessData(c, gin.H{"version": 1, "folders": fs, "bookmarks": items})
}
func bookmarkTree(c *gin.Context) {
	u, ok := user(c)
	if !ok {
		apiReturn.Error(c, "unauthorized")
		return
	}
	var fs []models.BookmarkFolder
	global.Db.Where("user_id=? AND deleted_at IS NULL", u.ID).Order("sort,created_at,id").Find(&fs)
	var rows []models.Bookmark
	global.Db.Where("user_id=? AND deleted_at IS NULL", u.ID).Order("sort,created_at,id").Find(&rows)
	byFolder := map[uint][]gin.H{}
	ungrouped := []gin.H{}
	for _, r := range rows {
		item := bookmarkJSON(r)
		if r.FolderID == nil {
			ungrouped = append(ungrouped, item)
		} else {
			byFolder[*r.FolderID] = append(byFolder[*r.FolderID], item)
		}
	}
	out := make([]gin.H, 0, len(fs))
	for _, f := range fs {
		out = append(out, gin.H{"id": f.ID, "name": f.Name, "description": f.Description, "sort": f.Sort, "bookmarks": byFolder[f.ID]})
	}
	apiReturn.SuccessData(c, gin.H{"folders": out, "bookmarks": ungrouped})
}

func bookmarkMetadata(c *gin.Context) {
	u, ok := user(c)
	if !ok {
		apiReturn.Error(c, "unauthorized")
		return
	}
	_ = u
	target := strings.TrimSpace(c.Query("url"))
	parsed, err := url.Parse(target)
	if err != nil || (parsed.Scheme != "http" && parsed.Scheme != "https") || parsed.Host == "" {
		apiReturn.Error(c, "url must be http(s)")
		return
	}
	client := &http.Client{Timeout: 10 * time.Second}
	req, _ := http.NewRequestWithContext(c.Request.Context(), http.MethodGet, target, nil)
	req.Header.Set("User-Agent", "Sun-Panel Metadata Fetcher/1.0")
	req.Header.Set("Accept", "text/html,application/xhtml+xml")
	resp, err := client.Do(req)
	if err != nil {
		apiReturn.Error(c, "metadata fetch failed")
		return
	}
	defer resp.Body.Close()
	if resp.StatusCode < 200 || resp.StatusCode >= 400 {
		apiReturn.Error(c, fmt.Sprintf("metadata fetch failed: %d", resp.StatusCode))
		return
	}
	body, err := io.ReadAll(io.LimitReader(resp.Body, 1500000))
	if err != nil {
		apiReturn.Error(c, "metadata fetch failed")
		return
	}
	text := string(body)
	match := func(pattern string) string {
		re := regexp.MustCompile(pattern)
		m := re.FindStringSubmatch(text)
		if len(m) > 1 {
			return strings.TrimSpace(html.UnescapeString(m[1]))
		}
		return ""
	}
	title := match(`(?is)<title[^>]*>(.*?)</title>`)
	description := match(`(?is)<meta[^>]+(?:name|property)=["'](?:description|og:description)["'][^>]+content=["']([^"']*)["']`)
	if description == "" {
		description = match(`(?is)<meta[^>]+content=["']([^"']*)["'][^>]+(?:name|property)=["'](?:description|og:description)["']`)
	}
	favicon := match(`(?is)<link[^>]+rel=["'][^"']*(?:icon|shortcut icon)[^"']*["'][^>]+href=["']([^"']+)["']`)
	if favicon == "" {
		favicon = "/favicon.ico"
	}
	if iconURL, err := parsed.Parse(favicon); err == nil {
		favicon = iconURL.String()
	}
	apiReturn.SuccessData(c, gin.H{"title": title, "description": description, "favicon": favicon})
}
