package models

import "time"

// Bookmark and BookmarkFolder mirror the bookmark SQL projection used by the
// frontend compatibility API. Tags are stored in BookmarkTag for portability.
type BookmarkFolder struct {
	ID          uint       `gorm:"primaryKey" json:"id"`
	UserID      uint       `gorm:"column:user_id;index" json:"userId"`
	Name        string     `json:"name"`
	Description string     `json:"description"`
	Sort        int        `json:"sort"`
	CreatedAt   time.Time  `json:"createTime"`
	UpdatedAt   time.Time  `json:"updateTime"`
	DeletedAt   *time.Time `gorm:"index" json:"-"`
}

func (BookmarkFolder) TableName() string { return "bookmark_folders" }

type Bookmark struct {
	ID          uint       `gorm:"primaryKey" json:"id"`
	UserID      uint       `gorm:"column:user_id;index" json:"userId"`
	FolderID    *uint      `gorm:"column:folder_id" json:"folderId"`
	Title       string     `json:"title"`
	URL         string     `gorm:"column:url" json:"url"`
	Description string     `json:"description"`
	Note        string     `json:"note"`
	Favicon     string     `json:"favicon"`
	IconJSON    string     `gorm:"column:icon_json" json:"-"`
	Sort        int        `json:"sort"`
	IsFavorite  int        `gorm:"column:is_favorite" json:"isFavorite"`
	CreatedAt   time.Time  `json:"createTime"`
	UpdatedAt   time.Time  `json:"updateTime"`
	DeletedAt   *time.Time `gorm:"index" json:"-"`
}

func (Bookmark) TableName() string { return "bookmarks" }

type BookmarkTag struct {
	BookmarkID uint      `gorm:"column:bookmark_id;primaryKey"`
	Tag        string    `gorm:"primaryKey" json:"tag"`
	CreatedAt  time.Time `json:"createTime"`
}

func (BookmarkTag) TableName() string { return "bookmark_tags" }
