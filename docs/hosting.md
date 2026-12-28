# The live Studio

https://studio.dhiltech.com runs on one small AWS machine that is **on only while it's used**.

- **Open it:** if it's asleep, the page asks for the Studio password and wakes it; that takes about 2 minutes.
  From a terminal: `deploy/wake-aws.sh`. Claude (MCP) can't wake it, so wake it first.
- **Sleep:** after 15 minutes with nobody using it and nothing running, it backs up every app's database and switches
  itself off. It wakes by itself 5 minutes before the next approved post or daily check, of any app.
- **Deploy:** push to `main` (not only docs). The pipeline builds the image, runs the tests in it, and deploys
  (`deploy/buildspec.yml`, `deploy/deploy-aws.sh`). `deploy/host/` is what runs on the machine.
- **Phone over USB** needs the phone plugged into the computer the Studio runs on, so use a Studio on your own computer
  for that (README, "Start it") and upload the clip to the live one.
- **Social accounts:** YouTube and LinkedIn need the redirect address shown in Settings before you connect them again.

The server itself (Terraform) and the one-time move of the old studios' data are described in the private SkillStar repo,
`skillstar-infra/terraform/studio`.
