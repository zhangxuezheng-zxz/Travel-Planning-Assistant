/** 在登录页也应用用户保存的页面主题，避免退出登录或刷新后暂时变回默认绿色。 */
export function applyStoredTheme() {
  try {
    document.documentElement.dataset.theme = localStorage.getItem('wander-theme') || 'green';
  } catch {
    /* 存储不可用时使用默认主题。 */
  }
}
