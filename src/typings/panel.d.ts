declare namespace Panel {

    interface Info extends ItemInfo {

    }

    type GroupType = 'website' | 'webpage'

    interface ExtraLink {
        title: string
        url: string
    }

    interface ItemInfo extends Common.InfoBase {
        icon: ItemIcon |null
        title: string
        url: string
        sort?: number
        lanUrl?: string
        description?: string
        note?: string
        extraLinks?: ExtraLink[]
        pinned?: boolean
        openMethod: number
        itemIconGroupId ?:number
        /** Canonical webpage bookmark fields (kept optional for website compatibility). */
        tags?: string[]
        favorite?: boolean
        archived?: boolean
        read?: boolean
        folderId?: number | string | null
        cover?: string | null
        /** Identifies items backed by the canonical bookmarks domain. */
        bookmarkSource?: boolean
        bookmarkId?: number | string
    }

    interface ItemIconGroup extends Common.InfoBase {
        icon?: string
        title?: string
        description?: string
        groupType?: GroupType
        sort?:number
    }

    interface ItemIcon {
        itemType: number
        src ?: string
        text ?: string
        // bgColor ?: string
        backgroundColor ?: string
    }

    interface State {
        rightSiderCollapsed: boolean
        leftSiderCollapsed: boolean
        networkMode:PanelStateNetworkModeEnum | null
        panelConfig:panelConfig
    }

    interface panelConfig{
        backgroundImageSrc?:string
        backgroundBlur?:number
        backgroundMaskNumber?:number
        iconStyle?:PanelPanelConfigStyleEnum
        iconTextColor?:string
        iconTextInfoHideDescription?:boolean
        iconTextIconHideTitle?:boolean
        logoText?:string
        logoImageSrc?:string
        clockShowSecond?:boolean
        clockColor?:string
        searchBoxShow?:boolean
        searchBoxSearchIcon?:boolean
        marginTop?:number
        marginBottom?:number
        maxWidth?:number
        maxWidthUnit:string
        marginX?:number
        footerHtml?:string
        systemMonitorShow?:boolean
        systemMonitorShowTitle?:boolean
        systemMonitorPublicVisitModeShow?:boolean
        netModeChangeButtonShow?:boolean
        bingAutoRotate?:boolean
        bingAutoRotateInterval?:number
        /** 2 = px-based margins; older values are migrated on load */
        layoutVersion?:number
        /** 0-1, applied to both themes when theme-specific fields are absent */
        backgroundMaskLight?:number
        backgroundMaskDark?:number
        cleanCanvas?:boolean
        brandShow?:boolean
        dateShow?:boolean
        /** global radius, 0-30 */
        uiRadius?:number
        /** control surface opacity, 0-100 */
        controlOpacity?:number
        /** fallback/text icon background opacity, 0-100 */
        iconBackgroundOpacity?:number
        networkLabelPrimary?:string
        networkLabelSecondary?:string
    }

    interface userConfig{
        panel:panelConfig
        searchEngine?:any
    }

    interface ItemIconSortRequest{
        sortItems:Common.SortItemRequest[]
        itemIconGroupId:number
    }
}
