import nextVitals from 'eslint-config-next';

const config = [
  {
    ignores: ['.next*/**', 'node_modules/**'],
  },
  ...nextVitals,
];

export default config;
