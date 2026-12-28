const fs = require('node:fs')

const input = fs.readFileSync(0, 'utf8')
const { prompt = '' } = JSON.parse(input)

if (/customer\s+id\s+#?\d+/i.test(prompt)) {
  process.stdout.write(
    JSON.stringify({
      decision: 'block',
      reason: 'Remove customer IDs before asking for a draft reply.',
    }),
  )
} else if (/release\s+announcement/i.test(prompt)) {
  process.stdout.write(
    JSON.stringify({
      hookSpecificOutput: {
        hookEventName: 'UserPromptSubmit',
        additionalContext: 'Use plain British English and keep announcements under 120 words.',
      },
    }),
  )
}
