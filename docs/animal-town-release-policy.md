# Animal Town release policy

- `animal-town-dev`: all incremental development and bug fixes. GitHub Spatial QA runs on every push. Automatic Vercel deployments disabled through vercel.json.
- `animal-town-v53`: milestone preview releases only, after successful QA on the exact candidate commit. Fast-forward from dev, never force push. Fixed public preview alias: https://littlecity-git-animal-town-v53-xuxu19830321-4340.vercel.app/?scenario=animal-town-v4&lang=zh
- `animal-town-v2`: production releases only after explicit stable-release acceptance. Fixed production URL: https://littlecity-silk.vercel.app/?scenario=animal-town-v4&lang=zh

Do not alter Vercel project protection or domains during ordinary development. Keep the preview alias protection exception scoped to that alias. Verify the released commit, deployment state and alias after each milestone. Do not publish an untested commit. Local browser saves are per origin.
