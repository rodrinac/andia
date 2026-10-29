// https://docs.expo.dev/guides/using-eslint/
const { defineConfig } = require('eslint/config');
const expoConfig = require('eslint-config-expo/flat');

// With ESLint 10, npm nests expo's lint plugins under eslint-config-expo, so the
// `typescript` import resolver can't be found from the project root by name.
const typescriptResolverPath = require.resolve('eslint-import-resolver-typescript', {
  paths: [require.resolve('eslint-config-expo/flat')],
});

const withNestedTypescriptResolver = (config) => {
  const resolvers = config.settings?.['import/resolver'];
  if (!resolvers?.typescript) return config;

  const { typescript, ...otherResolvers } = resolvers;
  return {
    ...config,
    settings: {
      ...config.settings,
      'import/resolver': { ...otherResolvers, [typescriptResolverPath]: typescript },
    },
  };
};

module.exports = defineConfig([
  expoConfig.map(withNestedTypescriptResolver),
  {
    ignores: ['dist/*'],
  },
  {
    // eslint-plugin-react's 'detect' relies on context.getFilename(), removed in ESLint 10.
    settings: {
      react: {
        version: require('react/package.json').version,
      },
    },
  },
]);
