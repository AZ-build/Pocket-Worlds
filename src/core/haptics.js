/**
 * Haptics: navigator.vibrate on Android; on iOS 18+ Safari, toggling a hidden
 * <input type="checkbox" switch> produces a light system haptic tick.
 */
let label = null;
function iosSwitch() {
  if (label) return label;
  const input = document.createElement('input');
  input.type = 'checkbox';
  input.setAttribute('switch', '');
  input.id = 'pw-haptic';
  label = document.createElement('label');
  label.htmlFor = 'pw-haptic';
  const wrap = document.createElement('div');
  wrap.style.cssText = 'position:fixed;left:-100px;top:-100px;width:1px;height:1px;overflow:hidden;opacity:0;pointer-events:none';
  wrap.append(input, label);
  document.body.appendChild(wrap);
  return label;
}

export function haptic(ms = 10) {
  try {
    if (navigator.vibrate) { navigator.vibrate(ms); return; }
    if (/iPhone|iPad/.test(navigator.userAgent)) iosSwitch().click();
  } catch { /* ignore */ }
}
