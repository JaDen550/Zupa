import React from 'react';
import { Text as RNText, TextInput as RNTextInput } from 'react-native';

// Text that cannot be blown up by the phone's "font size" setting beyond a small allowance
// (the global patch in lib/textScale.js is not honoured by newer React Native versions, so every screen imports Text from here).
const CAP = 1.05;
export const Text = React.forwardRef(function Text(props, ref) {
  return <RNText ref={ref} maxFontSizeMultiplier={CAP} {...props} />;
});
export const TextInput = React.forwardRef(function TextInput(props, ref) {
  return <RNTextInput ref={ref} maxFontSizeMultiplier={CAP} {...props} />;
});
