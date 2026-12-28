const PASSWORD_RULES = [
  { id: 'length', label: 'At least 8 characters', test: (pw) => pw.length >= 8 },
  { id: 'upper', label: 'One uppercase letter (A-Z)', test: (pw) => /[A-Z]/.test(pw) },
  { id: 'lower', label: 'One lowercase letter (a-z)', test: (pw) => /[a-z]/.test(pw) },
  { id: 'number', label: 'One number (0-9)', test: (pw) => /\d/.test(pw) },
  { id: 'special', label: 'One special symbol (!@#$...)', test: (pw) => /[^A-Za-z0-9]/.test(pw) },
];

function evaluatePassword(password) {
  const value = String(password || '');
  const results = PASSWORD_RULES.map((rule) => ({
    id: rule.id,
    label: rule.label,
    passed: rule.test(value),
  }));
  const passedCount = results.filter((r) => r.passed).length;
  const isValid = value.length <= 128 && passedCount === PASSWORD_RULES.length;

  return {
    isValid,
    score: passedCount,
    maxScore: PASSWORD_RULES.length,
    rules: results,
  };
}

module.exports = { PASSWORD_RULES, evaluatePassword };
