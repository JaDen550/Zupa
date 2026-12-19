// Android lets people make all text bigger in the phone settings, which can crowd a shopping screen.
// Allow a little of it (for readability) but cap it, app-wide.
import { Text, TextInput } from 'react-native';

const CAP = 1.08;
function cap(Comp) {
  try {
    if (Comp && typeof Comp.render === 'function' && !Comp.__capped) {
      const orig = Comp.render;
      Comp.render = function render(props, ref) {
        return orig.call(this, { ...props, maxFontSizeMultiplier: props && props.maxFontSizeMultiplier != null ? props.maxFontSizeMultiplier : CAP }, ref);
      };
      Comp.__capped = true;
    } else if (Comp) {
      Comp.defaultProps = { ...(Comp.defaultProps || {}), maxFontSizeMultiplier: CAP };
    }
  } catch { /* never block the app over this */ }
}
cap(Text); cap(TextInput);
