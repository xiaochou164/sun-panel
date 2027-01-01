import { ss } from '@/utils/storage'
import { PanelPanelConfigStyleEnum, PanelStateNetworkModeEnum } from '@/enums'
import defaultBackground from '@/assets/defaultBackground.webp'
const LOCAL_NAME = 'panelStorage'

const legacyDefaultFooterHtml = '<div class="flex justify-center text-slate-300" style="margin-top:100px">Powered By <a href="https://github.com/hslr-s/sun-panel" target="_blank" class="ml-[5px]">Sun-Panel</a></div>'
const defaultFooterHtml = '<div style="display:flex;justify-content:center;align-items:center;gap:6px;color:var(--sp-bg-text-muted);font-size:11px;letter-spacing:.01em"><span>Powered by</span><a href="https://github.com/hslr-s/sun-panel" target="_blank" rel="noopener noreferrer" style="color:inherit;text-decoration:none">Sun-Panel</a></div>'

export function defaultStatePanelConfig(): Panel.panelConfig {
  return {
    backgroundImageSrc: defaultBackground,
    backgroundBlur: 0,
    backgroundMaskNumber: 0,
    iconStyle: PanelPanelConfigStyleEnum.icon,
    iconTextColor: '#ffffff',
    iconTextInfoHideDescription: false,
    iconTextIconHideTitle: false,
    logoText: 'Sun-Panel',
    logoImageSrc: '',
    clockShowSecond: false,
    searchBoxShow: false,
    searchBoxSearchIcon: false,
    marginBottom: 35,
    marginTop: 35,
    maxWidth: 1200,
    maxWidthUnit: 'px',
    marginX: 50,
    layoutVersion: 2,
    footerHtml: defaultFooterHtml,
    systemMonitorShow: false,
    systemMonitorShowTitle: true,
    systemMonitorPublicVisitModeShow: false,
    netModeChangeButtonShow: true,
    bingAutoRotate: false,
    bingAutoRotateInterval: 60,
    backgroundMaskLight: 0.35,
    backgroundMaskDark: 0.6,
    cleanCanvas: false,
    brandShow: true,
    dateShow: true,
    uiRadius: 16,
    controlOpacity: 40,
    iconBackgroundOpacity: 12,
    networkLabelPrimary: '默认链接',
    networkLabelSecondary: '内网链接',
  }
}

export function normalizePanelConfig(config?: Partial<Panel.panelConfig> | null): Panel.panelConfig {
  const source = config ?? {}
  const merged: Panel.panelConfig = { ...defaultStatePanelConfig(), ...source }
  if (merged.footerHtml === legacyDefaultFooterHtml)
    merged.footerHtml = defaultFooterHtml
  // v1 stored margins as percentages / tiny pixel values. Convert them once to
  // the new px-based layout so existing installations keep a comfortable rhythm.
  if (Number(source.layoutVersion ?? 0) < 2) {
    const top = Number(merged.marginTop)
    const bottom = Number(merged.marginBottom)
    const x = Number(merged.marginX)
    merged.marginTop = Math.round(Math.min(50, Math.max(0, Number.isFinite(top) ? top : 10)) * 3.5)
    merged.marginBottom = Math.round(Math.min(50, Math.max(0, Number.isFinite(bottom) ? bottom : 10)) * 3.5)
    merged.marginX = Math.max(50, Math.min(100, Number.isFinite(x) ? x : 5) * 10)
    merged.layoutVersion = 2
  }
  return merged
}

export function defaultState(): Panel.State {
  return {
    rightSiderCollapsed: false,
    leftSiderCollapsed: false,
    networkMode: PanelStateNetworkModeEnum.wan,
    panelConfig: { ...defaultStatePanelConfig() },
  }
}

export function getLocalState(): Panel.State {
  const localState = ss.get(LOCAL_NAME)
  const state = { ...defaultState(), ...localState }
  state.panelConfig = normalizePanelConfig(state.panelConfig)
  return state
}

export function setLocalState(state: Panel.State) {
  ss.set(LOCAL_NAME, state)
}

export function removeLocalState() {
  ss.remove(LOCAL_NAME)
}
