const message = process.env.VERCEL_GIT_COMMIT_MESSAGE || '';

if (/\[skip deploy\]/i.test(message)) {
  console.log('Skipping Vercel build because commit message contains [skip deploy].');
  process.exit(0);
}

process.exit(1);
