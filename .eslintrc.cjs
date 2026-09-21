module.exports = {
  root: true,
  extends: ['@antfu'],
  rules: {
    'no-console': process.env.NODE_ENV === 'production' ? 'error' : 'off', // 取消打印标红提醒
  },
  overrides: [
    {
      files: ['worker/**/*.ts', 'tests/**/*.ts'],
      rules: {
        'max-statements-per-line': 'off',
        'no-mixed-operators': 'off',
      },
    },
  ],
}
