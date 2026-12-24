// Learn more: https://docs.expo.dev/guides/customizing-metro
const { getDefaultConfig } = require('expo/metro-config');

const config = getDefaultConfig(__dirname);
const defaults = config.transformer.getTransformOptions;

// OX-4: a module runs when it is first used, not when the screen naming it loads, so opening the
// app does not run the code of pages nobody has opened. Expo leaves this off by default.
config.transformer.getTransformOptions = async (...args) => {
  const options = await defaults(...args);
  return { ...options, transform: { ...options.transform, inlineRequires: true } };
};

module.exports = config;
