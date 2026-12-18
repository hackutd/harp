# Changelog

## [0.32.0](https://github.com/hackutd/harp/compare/v0.31.0...v0.32.0) (2026-12-18)


### Features

* add issue templates ([46c1893](https://github.com/hackutd/harp/commit/46c1893201127b61a086006955dcd807ce47a296))
* add issue templates ([fd0eff5](https://github.com/hackutd/harp/commit/fd0eff570d22b1c3b9af093795082a8d1b4952a8))
* **hackathons:** scope applications and reviews per hackathon ([#381](https://github.com/hackutd/harp/issues/381)) ([03671ab](https://github.com/hackutd/harp/commit/03671ab6022c5714246fd44d6bebfb71eaf49d59))


### Bug Fixes

* **api:** refuse to start on a database behind its migrations ([#380](https://github.com/hackutd/harp/issues/380)) ([93e61ed](https://github.com/hackutd/harp/commit/93e61ed06a0959e48de32f3baa4cf05f031d9db4))
* placeholder on reproduce textarea ([1362c77](https://github.com/hackutd/harp/commit/1362c77bfa997c63531093a357b7365eec965c94))

## [0.31.0](https://github.com/hackutd/harp/compare/v0.30.0...v0.31.0) (2026-12-15)


### Features

* **demo:** add ENV=demo mode for a public demo deployment ([#371](https://github.com/hackutd/harp/issues/371)) ([75ad2ed](https://github.com/hackutd/harp/commit/75ad2ed717c80d24811f8b1e2d0c69395109dd97))
* **demo:** show Poyo with prod's starters and no model ([#378](https://github.com/hackutd/harp/issues/378)) ([f4ceddd](https://github.com/hackutd/harp/commit/f4cedddb8931233acaa61fae6426b8475256e330))
* **hackathons:** scope settings and roles per hackathon ([#369](https://github.com/hackutd/harp/issues/369)) ([e9010b9](https://github.com/hackutd/harp/commit/e9010b90d57d0e17f25c7cd2489eef8846a4535a))


### Bug Fixes

* **admin:** open the applicants page on the status filter ([#379](https://github.com/hackutd/harp/issues/379)) ([81880f8](https://github.com/hackutd/harp/commit/81880f83ea951b5f2ce2506358d706b6671bc2c3))
* **demo:** make the demo notice a small translucent overlay, at the top on mobile ([#375](https://github.com/hackutd/harp/issues/375)) ([bc2b179](https://github.com/hackutd/harp/commit/bc2b179064dc281dc598880a45d4ab69aed24293))
* **demo:** skip the login flash and seed the 2026 schedule ([#376](https://github.com/hackutd/harp/issues/376)) ([e6e10de](https://github.com/hackutd/harp/commit/e6e10de102c05da307d4ae46b04f9288d58a07e9))
* **deps:** patch Go 1.27.5, x/net, chi, otel and react-router ([#370](https://github.com/hackutd/harp/issues/370)) ([e1c47e0](https://github.com/hackutd/harp/commit/e1c47e06e4f58f9c89dd667c9471e236150f3eef))
* **docs:** render the Swagger spec when descriptions contain {{ ([#377](https://github.com/hackutd/harp/issues/377)) ([a4f56a0](https://github.com/hackutd/harp/commit/a4f56a0df708088632128a612dc08a6d282cff61))

## [0.30.0](https://github.com/hackutd/harp/compare/v0.29.0...v0.30.0) (2026-11-07)


### Features

* **codes:** super admin toggle to open sponsor codes when hacking starts ([#363](https://github.com/hackutd/harp/issues/363)) ([e755be8](https://github.com/hackutd/harp/commit/e755be855019a02e27770788c95dacf5c5dc37f0))

## [0.29.0](https://github.com/hackutd/harp/compare/v0.28.0...v0.29.0) (2026-11-07)


### Features

* **chat:** click Poyo to animate, slower tips, card save bars ([#361](https://github.com/hackutd/harp/issues/361)) ([3f7478e](https://github.com/hackutd/harp/commit/3f7478e154563f1071e1a1b21dd47d06ec6d87bf))

## [0.28.0](https://github.com/hackutd/harp/compare/v0.27.0...v0.28.0) (2026-11-07)


### Features

* **grading:** event-day controls on the hacker's grade page ([#357](https://github.com/hackutd/harp/issues/357)) ([bacdfa4](https://github.com/hackutd/harp/commit/bacdfa4a25d2c455dad06f68c6fe7b886dfd4e38))
* **hardware:** lend some items only against every teammate's license ([#359](https://github.com/hackutd/harp/issues/359)) ([d590029](https://github.com/hackutd/harp/commit/d590029458d3d6ff0e53264a7ef6655ee2b44b29))


### Bug Fixes

* **scans:** queue accepted hackers who can't check in as walk-ins ([#360](https://github.com/hackutd/harp/issues/360)) ([36393b8](https://github.com/hackutd/harp/commit/36393b8d6eda99282457198dc404f207e220a221))

## [0.27.0](https://github.com/hackutd/harp/compare/v0.26.1...v0.27.0) (2026-11-07)


### Features

* **chat:** Poyo, a hacker assistant on Gemini and the hackerpack ([#354](https://github.com/hackutd/harp/issues/354)) ([10c9c9d](https://github.com/hackutd/harp/commit/10c9c9d8a46dbcfcbb0db02043777a88f1dc3c56))
* **chat:** show questions left and a sad Poyo when blocked ([#355](https://github.com/hackutd/harp/issues/355)) ([d6bdbbd](https://github.com/hackutd/harp/commit/d6bdbbd35acfbd61b9c0f83e719723cdf49db128))
* **jury:** import the jury CSV and tell hackers their table ([#356](https://github.com/hackutd/harp/issues/356)) ([1db4f42](https://github.com/hackutd/harp/commit/1db4f429fc56e5df3cb12c0da9f770fc4f348719))


### Bug Fixes

* **hardware:** leave the request open when a return is partial ([#352](https://github.com/hackutd/harp/issues/352)) ([3f0d568](https://github.com/hackutd/harp/commit/3f0d568b88f85029095597a226422fca26050955))

## [0.26.1](https://github.com/hackutd/harp/compare/v0.26.0...v0.26.1) (2026-11-06)


### Bug Fixes

* **teams:** match the Create team title's top and left space ([1d482ba](https://github.com/hackutd/harp/commit/1d482ba7a4a9914c2328860f094451600523217a))

## [0.26.0](https://github.com/hackutd/harp/compare/v0.25.0...v0.26.0) (2026-11-06)


### Features

* **directory:** add a read-only Teams tab ([#345](https://github.com/hackutd/harp/issues/345)) ([16a8416](https://github.com/hackutd/harp/commit/16a8416d30330a3c26bfeceb6ca9fdcb6b8af08c))
* **emails:** add SendGrid unsubscribe links to custom emails ([#326](https://github.com/hackutd/harp/issues/326)) ([9a47534](https://github.com/hackutd/harp/commit/9a4753418d7b9ff3ad8c2aab6b9c218aae5c1de7))
* **hardware:** labelled 3D print button and locked print form ([#347](https://github.com/hackutd/harp/issues/347)) ([20dedfa](https://github.com/hackutd/harp/commit/20dedfadad9ec431d827f646b4fafc1bf53eef8e))
* **hardware:** lend event hardware through team requests ([#334](https://github.com/hackutd/harp/issues/334)) ([449af4f](https://github.com/hackutd/harp/commit/449af4f455ddda1d941dc5e3930a0b4fd474e404))
* **hardware:** share desk controls and compact printer previews ([d0c636f](https://github.com/hackutd/harp/commit/d0c636f26c6d305d2fec80354f44b44f3a3037ef))
* **nav:** unread count on Notifications and a Create team circle ([#348](https://github.com/hackutd/harp/issues/348)) ([5a60201](https://github.com/hackutd/harp/commit/5a60201aca2ea7ec51347ccb30043cacb93435f9))
* **notifications:** push back selected scheduled notifications ([#341](https://github.com/hackutd/harp/issues/341)) ([89abc7f](https://github.com/hackutd/harp/commit/89abc7f497c1cd3673e67ddea138950c152473a6))
* **portal:** show checked-in status on the hacker status card ([#332](https://github.com/hackutd/harp/issues/332)) ([b1dd593](https://github.com/hackutd/harp/commit/b1dd5932c13134511641d6ca27c6bde7d5435fdd))
* **prints:** add 3D print requests and a team requests page ([#336](https://github.com/hackutd/harp/issues/336)) ([5988ca1](https://github.com/hackutd/harp/commit/5988ca183b7abf84f5f02acc8a9094a126e4be4c))
* **prints:** let hackers reply to the desk in text ([#344](https://github.com/hackutd/harp/issues/344)) ([6baf0f9](https://github.com/hackutd/harp/commit/6baf0f9c295088dd983116039a50115b16257e74))
* **rsvp:** give up pending spots and let hackers withdraw ([#333](https://github.com/hackutd/harp/issues/333)) ([c314666](https://github.com/hackutd/harp/commit/c314666ca36e0dac5b12e06e7838b255f23ef956))
* **scans:** flag under-18 hackers and cut scan round trips ([#349](https://github.com/hackutd/harp/issues/349)) ([65f68ff](https://github.com/hackutd/harp/commit/65f68ff3b7aff8a08c6df0e19c769300f18434e4))
* **sponsors:** fold challenge tracks into sponsors ([#342](https://github.com/hackutd/harp/issues/342)) ([15149ab](https://github.com/hackutd/harp/commit/15149ab5fbf64c986502d4ef36e7b57937e29ebe))
* **superadmin:** admit a hacker by email from the danger zone ([#346](https://github.com/hackutd/harp/issues/346)) ([a04447f](https://github.com/hackutd/harp/commit/a04447ff8116e5f7798374aba00140da0d780d2c))
* **teams:** central teams with invites, and sponsor code pools ([#343](https://github.com/hackutd/harp/issues/343)) ([4935e4e](https://github.com/hackutd/harp/commit/4935e4e277ce76d738bc3392a3a42b7df1325b63))
* **wallet:** official Wallet badge and a Zero Day event pass ([#338](https://github.com/hackutd/harp/issues/338)) ([9408c67](https://github.com/hackutd/harp/commit/9408c67a4c70fd555f5e2529b47fa4c8e63d292d))


### Bug Fixes

* **hardware:** size the requests panel to the request count ([#335](https://github.com/hackutd/harp/issues/335)) ([beefa09](https://github.com/hackutd/harp/commit/beefa0901bb82f9546615c24ffda1bf489d67b28))
* **portal:** keep the custom cursor on the login page only ([#350](https://github.com/hackutd/harp/issues/350)) ([1110405](https://github.com/hackutd/harp/commit/111040563487ed08045305c0773030dbb57b8980))
* **prints:** name the pickup spot ECSW 1.160 - Workshop ([#339](https://github.com/hackutd/harp/issues/339)) ([b7531fa](https://github.com/hackutd/harp/commit/b7531fa1aeb4e49bbec441fdaf2f91738b4d4e07))
* sign person QR codes and confirm directory actions ([#331](https://github.com/hackutd/harp/issues/331)) ([c40c6e7](https://github.com/hackutd/harp/commit/c40c6e787029ebba0f397adf5b13756b65bba13c))
* **wallet:** ship poster art as artwork.png and move email to a field ([#340](https://github.com/hackutd/harp/issues/340)) ([ecd0474](https://github.com/hackutd/harp/commit/ecd04743a99016994b5c4cbefc86e54d5e7ba7cd))

## [0.25.0](https://github.com/hackutd/harp/compare/v0.24.0...v0.25.0) (2026-10-28)


### Features

* **notifications:** target scheduled notifications at a meal group ([#325](https://github.com/hackutd/harp/issues/325)) ([de78aab](https://github.com/hackutd/harp/commit/de78aabfd2ca6ef776a42c19799f2a21bdddc54b))


### Bug Fixes

* **auth:** replace OAuth callback in history after sign-in ([#327](https://github.com/hackutd/harp/issues/327)) ([2544d60](https://github.com/hackutd/harp/commit/2544d60b2d1d8ac192f1b5d43e9d15b799971d3e))
* **emails:** address previews and test sends by your own name ([#323](https://github.com/hackutd/harp/issues/323)) ([2ea8fd2](https://github.com/hackutd/harp/commit/2ea8fd2ccaad9ea8740525eddbbd36e8aea58725))
* hide review vote counts from hackers on /applications/me ([#329](https://github.com/hackutd/harp/issues/329)) ([4119bed](https://github.com/hackutd/harp/commit/4119bed3ecaa724257fa44a1e3599f676b82ad16))

## [0.24.0](https://github.com/hackutd/harp/compare/v0.23.1...v0.24.0) (2026-10-24)


### Features

* add CTF check-in verification API ([#301](https://github.com/hackutd/harp/issues/301)) ([51c7af7](https://github.com/hackutd/harp/commit/51c7af713d3aa0fcd518b8f829403ad1ab348a3c))
* **admin:** fold super admin reviews into the applicants page ([#302](https://github.com/hackutd/harp/issues/302)) ([25d1eb2](https://github.com/hackutd/harp/commit/25d1eb2702f309ae7f0c10fec03bfc4e3681f862))
* android install flow, mobile UI polish, user auth method ([#280](https://github.com/hackutd/harp/issues/280)) ([ec68067](https://github.com/hackutd/harp/commit/ec680671e7c5795517aed6acda0c5f63fa7d6e64))
* **directory:** notify sponsors and organizers when a connect request is accepted ([#288](https://github.com/hackutd/harp/issues/288)) ([77bf6af](https://github.com/hackutd/harp/commit/77bf6af2eade06a83f6e71200aabdcddc29d2ba5))
* **directory:** replay the welcome and confirm hiding your card ([#297](https://github.com/hackutd/harp/issues/297)) ([e73d532](https://github.com/hackutd/harp/commit/e73d532147f7808ef470f2e1cb8e9849ac9df028))
* **emails:** edit every email from a super admin Emails page ([#303](https://github.com/hackutd/harp/issues/303)) ([5edcf44](https://github.com/hackutd/harp/commit/5edcf448e08823e9b5596b55bc88ab339fb729c3))
* **emails:** send emails to filtered lists from the Emails page ([#312](https://github.com/hackutd/harp/issues/312)) ([85ee02f](https://github.com/hackutd/harp/commit/85ee02fbf0f07efb47614933e7be6e9d2611fafd))
* **emails:** upload images and attach PDFs to emails ([#313](https://github.com/hackutd/harp/issues/313)) ([b03c191](https://github.com/hackutd/harp/commit/b03c1917187a3dfce63cd978e0b38e8ddd9f66be))
* **hacker:** add attendee directory with connections ([#267](https://github.com/hackutd/harp/issues/267)) ([52c9695](https://github.com/hackutd/harp/commit/52c969573e79b5935bb058f717cb242b3268637d))
* **hacker:** connect by QR scan and share profile at sponsor booths ([#268](https://github.com/hackutd/harp/issues/268)) ([d8ca3a5](https://github.com/hackutd/harp/commit/d8ca3a5a5338e58463b501e4e7465c99e469de79))
* **hacker:** prompt for push notifications in browser tabs ([#265](https://github.com/hackutd/harp/issues/265)) ([9404d26](https://github.com/hackutd/harp/commit/9404d266629d48300ef3cfa0d059fa5bd802a40c))
* **hacker:** swipeable Explore card deck on phones ([#273](https://github.com/hackutd/harp/issues/273)) ([1f184a8](https://github.com/hackutd/harp/commit/1f184a831915e06c84f5541f5e9fce7c5a026a0c))
* **mailer:** only mail organizers on staging ([ecc2d0e](https://github.com/hackutd/harp/commit/ecc2d0e6ab09748b89c014f90f49f311f21fa6ab))
* **schedule:** admin timeline on hacker desktop schedule ([#309](https://github.com/hackutd/harp/issues/309)) ([b986ecb](https://github.com/hackutd/harp/commit/b986ecbd75048a97f5943324082ea4960b489411))
* **schedule:** swipe one day at a time on phones ([#321](https://github.com/hackutd/harp/issues/321)) ([2df62aa](https://github.com/hackutd/harp/commit/2df62aac945b772df20a60fa8394d68232ae96a2))
* **schedule:** timeline admin schedule with tags and calendar sidebar ([#308](https://github.com/hackutd/harp/issues/308)) ([0bf2b5a](https://github.com/hackutd/harp/commit/0bf2b5a361c0f5343cffb3f513b216b06fe42d73))
* **sponsor:** custom sponsor tiers with order and rename ([#270](https://github.com/hackutd/harp/issues/270)) ([138d5d1](https://github.com/hackutd/harp/commit/138d5d1a57737161ac4aeaca608e201e40dcb359))
* **sponsor:** mobile portal, team tree, scan tab and booth visitors ([#284](https://github.com/hackutd/harp/issues/284)) ([05d6c68](https://github.com/hackutd/harp/commit/05d6c68bd4c5281f2d4b92ade4f44b0df59f73e9))
* **walk-ins:** point promoted walk-ins at their Harp QR, show walk-in status in the portal ([#272](https://github.com/hackutd/harp/issues/272)) ([85cce37](https://github.com/hackutd/harp/commit/85cce37844e38dd5bdeb20fc4aeee74189955dc2))


### Bug Fixes

* **api:** honor CLIENT_IP_HEADER only from a trusted edge peer ([#292](https://github.com/hackutd/harp/issues/292)) ([26b5777](https://github.com/hackutd/harp/commit/26b57772569eda199bb2afd431491213c936f209))
* **deps:** bump zod to 4.6.7 for GHSA-mrhx-c7xc-m3w5 ([#322](https://github.com/hackutd/harp/issues/322)) ([d66327a](https://github.com/hackutd/harp/commit/d66327a496fc7880094ba89c25d52ad32fb107e7))
* **deps:** drop eslint-plugin-boundaries to clear braces alert ([#293](https://github.com/hackutd/harp/issues/293)) ([6f2a6dc](https://github.com/hackutd/harp/commit/6f2a6dc01a99151ad9ef3b40e483e0e7d5d9740b))
* **deps:** patch handlebars and grpc Dependabot alerts ([#283](https://github.com/hackutd/harp/issues/283)) ([df7da3f](https://github.com/hackutd/harp/commit/df7da3f015ea5b6cb48d81513fd5481c76b199c4))
* **directory:** keep the phone profile card from squishing ([#320](https://github.com/hackutd/harp/issues/320)) ([de186fd](https://github.com/hackutd/harp/commit/de186fd6d7d56f354fe63e6ca28dbdb948cabda0))
* **directory:** show organizers the same welcome and confetti ([#299](https://github.com/hackutd/harp/issues/299)) ([7634a0a](https://github.com/hackutd/harp/commit/7634a0aea2dbc1caaae4890cc00059750cce3f15))
* **hacker:** download the acceptance ticket as a transparent PNG ([#269](https://github.com/hackutd/harp/issues/269)) ([89c0665](https://github.com/hackutd/harp/commit/89c066531f31158b2776b8807b267387a19d809d))
* **hacker:** keep the note box unfocused when a card opens, no extra button ([051a49a](https://github.com/hackutd/harp/commit/051a49ace78f7ebc315d33fc3cc2c12c8d3cc14f))
* **hacker:** open the Explore note box only when asked, pull the page up ([8fa9eed](https://github.com/hackutd/harp/commit/8fa9eedac009623dc5fac181ef0587f8e7dae687))
* **hacker:** render label links on every apply field ([#264](https://github.com/hackutd/harp/issues/264)) ([aab7dbf](https://github.com/hackutd/harp/commit/aab7dbf6800ae8fc8a82d936ebed002410601ba6))
* **hacker:** stop tab flashes and link decision alerts to the application ([#275](https://github.com/hackutd/harp/issues/275)) ([ac1c434](https://github.com/hackutd/harp/commit/ac1c4345e86ccfc333931cf48e017f90a399c1da))
* **mailer:** let magic links through the staging guard ([e51352d](https://github.com/hackutd/harp/commit/e51352d32237c461af7a77043c906582d3e66003))
* **notifications:** reach higher roles and open tapped URLs on iOS ([#278](https://github.com/hackutd/harp/issues/278)) ([8d872e1](https://github.com/hackutd/harp/commit/8d872e1e27863d882a65043a6a96ac1dfcd55114))
* **notifications:** start bookkeeping deadline after delivery ([#277](https://github.com/hackutd/harp/issues/277)) ([d080712](https://github.com/hackutd/harp/commit/d0807127b5ffa73a43521668bce4581c1f17677e))
* **push:** cap record size so Firefox on Android accepts pushes ([#298](https://github.com/hackutd/harp/issues/298)) ([6ba3751](https://github.com/hackutd/harp/commit/6ba3751f30020d7ea5e06b69c58b02d0b0441d05))
* **push:** report enable failures and survive cold starts ([#295](https://github.com/hackutd/harp/issues/295)) ([7ffd884](https://github.com/hackutd/harp/commit/7ffd8845e581eeadacdf2fcc011869df02e20c1b))
* **pwa:** reload a resumed app when a new build is deployed ([#285](https://github.com/hackutd/harp/issues/285)) ([f55e114](https://github.com/hackutd/harp/commit/f55e114bbc711b17048f0beb3bec8cfe751c01c9))
* reroute to app instead of browser on qr code connect ([e4d2843](https://github.com/hackutd/harp/commit/e4d2843c506a6cbd9147850a5755561fc143555a))
* **scan:** mirror the scanner preview only for front cameras ([#286](https://github.com/hackutd/harp/issues/286)) ([c6d014a](https://github.com/hackutd/harp/commit/c6d014a74aa62e6325935371d2c7cc68cf96c783))
* **schedule:** match tag rename and delete ignoring case ([#310](https://github.com/hackutd/harp/issues/310)) ([be30272](https://github.com/hackutd/harp/commit/be3027276812c0e1d8264d5878b8846bb8180712))
* **security:** link applicant URLs only when they are http(s) ([#296](https://github.com/hackutd/harp/issues/296)) ([8b11eee](https://github.com/hackutd/harp/commit/8b11eee5dc72cf09c24125706b99d0eba9910337))
* **security:** only accept http(s) links for sponsor websites and hacker links ([#290](https://github.com/hackutd/harp/issues/290)) ([884f9d8](https://github.com/hackutd/harp/commit/884f9d8393099c3bf5071a6c0373f5f7257033fa))
* **share-ticket:** serve ticket images with nosniff and refuse non-JPEG uploads ([#289](https://github.com/hackutd/harp/issues/289)) ([6793df7](https://github.com/hackutd/harp/commit/6793df7c25f9976931dbf535a67e7891881bf521))
* **sponsor:** drop extra padding around shared hacker pages ([#311](https://github.com/hackutd/harp/issues/311)) ([878188b](https://github.com/hackutd/harp/commit/878188ba0c893970a01bc31b8f8a31312c872014))
* **sponsor:** light logo tile and full-height applicants table on phones ([#287](https://github.com/hackutd/harp/issues/287)) ([8fba8f0](https://github.com/hackutd/harp/commit/8fba8f009409f05d754d4461644e6729d0b8df9e))
* **ui:** steady scan tabs and tidy the sponsor table on phones ([#300](https://github.com/hackutd/harp/issues/300)) ([774e945](https://github.com/hackutd/harp/commit/774e945f591fb511d3f46bf64131759583b5fb24))


### Performance Improvements

* lighter first load, auth, directory photos and queries ([#276](https://github.com/hackutd/harp/issues/276)) ([64e6c81](https://github.com/hackutd/harp/commit/64e6c81e4040ed43106a00a53703368d202b2c27))

## [0.23.1](https://github.com/hackutd/harp/compare/v0.23.0...v0.23.1) (2026-10-12)


### Bug Fixes

* **hacker:** ticket art missing from snapshots on iOS ([#262](https://github.com/hackutd/harp/issues/262)) ([1511ec7](https://github.com/hackutd/harp/commit/1511ec7d8aec383ff8d2d32d631e40ffb3a6df03))

## [0.23.0](https://github.com/hackutd/harp/compare/v0.22.0...v0.23.0) (2026-10-12)


### Features

* **hacker:** public landing page for shared tickets ([#260](https://github.com/hackutd/harp/issues/260)) ([7bf7b0a](https://github.com/hackutd/harp/commit/7bf7b0aef572227df265efbe3eb5769118d310b2))

## [0.22.0](https://github.com/hackutd/harp/compare/v0.21.1...v0.22.0) (2026-10-12)


### Features

* **hacker:** download the ticket, share the image itself on phones ([628de23](https://github.com/hackutd/harp/commit/628de23cc46d51f310107f9e1c4ec20b8505e08e))
* **hacker:** download the ticket, share the image itself on phones ([628de23](https://github.com/hackutd/harp/commit/628de23cc46d51f310107f9e1c4ec20b8505e08e))
* **hacker:** download the ticket, share the image itself on phones ([5676799](https://github.com/hackutd/harp/commit/567679929fb6f8f59d1fcde418e2c0c9a91aaf37))

## [0.21.1](https://github.com/hackutd/harp/compare/v0.21.0...v0.21.1) (2026-10-12)


### Performance Improvements

* **hacker:** upload share ticket while it prints ([af990f2](https://github.com/hackutd/harp/commit/af990f28a0dc026950eeeb2947acb1ab85c7f0ad))
* **hacker:** upload share ticket while it prints ([c77dedd](https://github.com/hackutd/harp/commit/c77dedd150433a5e37a47a6de1e80137f41254d8))

## [0.21.0](https://github.com/hackutd/harp/compare/v0.20.0...v0.21.0) (2026-10-12)


### Features

* **hacker:** acceptance ticket with LinkedIn sharing ([9133228](https://github.com/hackutd/harp/commit/9133228b72c64f82ac6a0fc100f7e2a2ef7db840))
* **hacker:** acceptance ticket with LinkedIn sharing ([28728ed](https://github.com/hackutd/harp/commit/28728ed390c43ad53e72f3c1f176ec5c3310526d))
* **hacker:** zero day wordmark and smaller name on ticket ([7260f2b](https://github.com/hackutd/harp/commit/7260f2b5059dc63dcdb2f5a8cf109e529f2b8171))
* **hacker:** zero day wordmark and smaller name on ticket ([6976d08](https://github.com/hackutd/harp/commit/6976d089a27768bd39889bd123a7d29a67bd6958))
* **sponsor:** status filter, on-site interviews, and polish ([107a20d](https://github.com/hackutd/harp/commit/107a20da9513364b34876f1a0aa0b971b2440fbd))
* **sponsor:** status filter, on-site interviews, and polish ([2addc72](https://github.com/hackutd/harp/commit/2addc72b7c95b0d96a086753a2ddd4d15b09dd62))

## [0.20.0](https://github.com/hackutd/harp/compare/v0.19.0...v0.20.0) (2026-10-12)


### Features

* **sponsor:** add interest filter for interview opt-ins ([9384809](https://github.com/hackutd/harp/commit/93848092d6ba6d7a50337fa746e63c0b1574ae8b))
* **sponsor:** add interest filter for interview opt-ins ([b952a00](https://github.com/hackutd/harp/commit/b952a0073f4fb2d88a95a844f9ca01d2a8fcb207))


### Bug Fixes

* **grading:** restore resume button for admin grading view ([5c857ff](https://github.com/hackutd/harp/commit/5c857ff2c0d9949856f61e0e96bc8d589b52eaf7))
* **grading:** restore resume button for admin grading view ([124e57c](https://github.com/hackutd/harp/commit/124e57c0ea12d71850316334e93b571bbf81343f))

## [0.19.0](https://github.com/hackutd/harp/compare/v0.18.0...v0.19.0) (2026-10-12)


### Features

* **portal:** sponsor priority toggle and check-in in filters ([f719d2f](https://github.com/hackutd/harp/commit/f719d2f47d6b71e8a282bcd55afa1c6154eb8ff5))
* **sponsor:** priority checkbox toggle in the filter bar ([1b24681](https://github.com/hackutd/harp/commit/1b246818fd46b69d35c8f6ee5c1b1d7e2fc87c8c))
* **sponsor:** priority filter and resume zips in parts of 200 ([b0de8df](https://github.com/hackutd/harp/commit/b0de8dfa3e4b369358b92e5113a04904c8773197))


### Bug Fixes

* **portal:** photo cropper crashes with "undefined is not an object (evaluating 'l.x')" when pinching ([#241](https://github.com/hackutd/harp/issues/241)) ([5a8488f](https://github.com/hackutd/harp/commit/5a8488f32d26978d0b95b5c21034de3308cea054))
* **portal:** scan page hugs the top on phones without scrolling, centres on desktop ([ba68bf1](https://github.com/hackutd/harp/commit/ba68bf1d0f55ee490869a2365aad73a5efd95e36))
* **portal:** sponsor filter divider and inline range apply ([11fc879](https://github.com/hackutd/harp/commit/11fc879336a650e926a5a4cf90063da2df78a05a))
* **sponsor:** keep the priority badge visible beside truncated names ([7887dc3](https://github.com/hackutd/harp/commit/7887dc36c209c5973ce494746179fe8d4d67d97c))
* **sponsor:** show download errors and a loading state on exports ([859ca31](https://github.com/hackutd/harp/commit/859ca31ad1f93a82732df4fddb4ea88624bbe5fc))
* **sponsor:** show download errors and a loading state on exports ([183011e](https://github.com/hackutd/harp/commit/183011eac8b02b7f27163ae64cd1aee3dad5b280))


### Performance Improvements

* **sponsor:** prefetch resumes for faster zip downloads ([50942b5](https://github.com/hackutd/harp/commit/50942b59b5c67dc3fe2c869988a3e1cf21d159f4))
* **sponsor:** prefetch resumes for faster zip downloads ([1acec3d](https://github.com/hackutd/harp/commit/1acec3db764bad4acc11014c38371e08cfd6e03b))

## [0.18.0](https://github.com/hackutd/harp/compare/v0.17.0...v0.18.0) (2026-10-11)


### Features

* add priority to important dates ([f232f9f](https://github.com/hackutd/harp/commit/f232f9f1e39cb4ff4d86280c30f66df8d0180840))
* add waves of releases for decisions  ([#226](https://github.com/hackutd/harp/issues/226)) ([9001d36](https://github.com/hackutd/harp/commit/9001d36cd7524d1c74a093f1c0d6984fc962494e))
* let super admins hide schema fields from applicants ([#216](https://github.com/hackutd/harp/issues/216)) ([0fd297f](https://github.com/hackutd/harp/commit/0fd297fa4c3857a92001967489f8be68338500c4))
* moveable city qr code ([#227](https://github.com/hackutd/harp/issues/227)) ([22250ab](https://github.com/hackutd/harp/commit/22250abeb906ad8db3b76bc6cd5b2b2f3e871b8b))
* **portal:** 3D QR city on the hacker scan page ([14aafe0](https://github.com/hackutd/harp/commit/14aafe0469353d9c4f57bec252c160be4d3c31e1))
* **portal:** enlarge the QR city card and zoom the iso view ([882f5df](https://github.com/hackutd/harp/commit/882f5df02ee9f2fe89546acdd28850833da663e4))
* **portal:** event stats and hourly scan chart on all applicants ([1ace1b5](https://github.com/hackutd/harp/commit/1ace1b54f7c922a75d66fe57d69a24f822b9b495))
* **portal:** grow QR city buildings into wide footprint slabs and lower the framing ([89fe0f3](https://github.com/hackutd/harp/commit/89fe0f3e91b3afac32479290060f5e064bcaf94f))
* **portal:** login sky, facade tints, billboards, cranes and helicopter for the QR city ([0763b9a](https://github.com/hackutd/harp/commit/0763b9a1b62b901ab1155deffe11b0ff62e8ba06))
* **portal:** merge QR city blocks, taller skyline, transparent canvas ([8bd4d0f](https://github.com/hackutd/harp/commit/8bd4d0f8092809f97c8583f0e39367246d443298))
* **portal:** notification seen dots, settings refresh, schedule polish ([#235](https://github.com/hackutd/harp/issues/235)) ([e9ba40b](https://github.com/hackutd/harp/commit/e9ba40b368ae4d22554e398062859a5d0b0a4e6d))
* **portal:** sponsor onboarding tour ([#239](https://github.com/hackutd/harp/issues/239)) ([316113b](https://github.com/hackutd/harp/commit/316113beb4b684e87925f958c0b22bf7eed12312))
* **portal:** upload and crop a profile photo ([#225](https://github.com/hackutd/harp/issues/225)) ([930c0fd](https://github.com/hackutd/harp/commit/930c0fd49ce6b70d4edcfcdc505013d78e8d110c))
* **portal:** Zero Day reskin, unified sidebar, and light/dark theme ([#222](https://github.com/hackutd/harp/issues/222)) ([8d2a8dd](https://github.com/hackutd/harp/commit/8d2a8dd962704b085ba2d58a6522e0e6116bbc27))
* **push:** decision alerts and Chrome FCM endpoint support ([#215](https://github.com/hackutd/harp/issues/215)) ([6d09a3e](https://github.com/hackutd/harp/commit/6d09a3efa70291eb6ba783fd63a95985e04adf48))
* sponsor portal with consented applicant search and resume zip ([#236](https://github.com/hackutd/harp/issues/236)) ([6f5adb8](https://github.com/hackutd/harp/commit/6f5adb8d171c911842538e94a152d052b3ceb27d))


### Bug Fixes

* **api:** drop unused erroringReader test helper flagged by staticcheck ([#237](https://github.com/hackutd/harp/issues/237)) ([2ab4710](https://github.com/hackutd/harp/commit/2ab47100c67d820b36bafff5f56b4a453f75bfb5))
* **deps:** bump golang.org/x/net to v0.60.0 and Go to 1.27.2 for the http2 vulnerabilities ([#220](https://github.com/hackutd/harp/issues/220)) ([2cabc57](https://github.com/hackutd/harp/commit/2cabc57536afe2f15b76cfc6a6e7622b23ffb461))
* honour sponsor and schedule edit toggles; audit cleanup ([#234](https://github.com/hackutd/harp/issues/234)) ([71c31e9](https://github.com/hackutd/harp/commit/71c31e92284311ad4e0999c8564a5fa8f7c28fd7))
* **portal:** error page on auth failure; hide travel until accepted ([#238](https://github.com/hackutd/harp/issues/238)) ([6269ee2](https://github.com/hackutd/harp/commit/6269ee2f26a1bf499050cf90c07d7519999a954c))
* **portal:** fit the photo cropper dialog on one screen ([a2eeaba](https://github.com/hackutd/harp/commit/a2eeabae8f560e3886265b3306379df05e23269f))
* **portal:** glass day strip and filter toggle on the hacker schedule, red today disc ([#229](https://github.com/hackutd/harp/issues/229)) ([1ca8ed5](https://github.com/hackutd/harp/commit/1ca8ed563464744c19a655181c6f1b213acc36ec))
* **portal:** keep Google sign-in state across windows ([#240](https://github.com/hackutd/harp/issues/240)) ([74d8f3f](https://github.com/hackutd/harp/commit/74d8f3fc0b03a212855d2d3c5d8e16b681514b97))
* **portal:** keep the RSVP and travel cards under the night sky ([#228](https://github.com/hackutd/harp/issues/228)) ([bd6ecd0](https://github.com/hackutd/harp/commit/bd6ecd0d72af0d86de981b5eaeac2d6ad51bebd6))
* **portal:** schedule filter snaps from the month title to the day strip; photo cropper fits one screen ([#230](https://github.com/hackutd/harp/issues/230)) ([c758215](https://github.com/hackutd/harp/commit/c758215ba60316c657078fed968e1357495ad111))
* **portal:** steady Saving state on the photo cropper save button ([#233](https://github.com/hackutd/harp/issues/233)) ([871f16c](https://github.com/hackutd/harp/commit/871f16c939ee9b8a596cefefe04b6b3137ac43d7))
* **portal:** white check mark in the schedule filter checkboxes ([#232](https://github.com/hackutd/harp/issues/232)) ([7e8cff8](https://github.com/hackutd/harp/commit/7e8cff844f67e8c7b899105fbc4e1f52dd9831ec))

## [0.17.0](https://github.com/hackutd/harp/compare/v0.16.0...v0.17.0) (2026-10-07)


### Features

* add AI detector! ([#208](https://github.com/hackutd/harp/issues/208)) ([59e3c6a](https://github.com/hackutd/harp/commit/59e3c6a65c9880da0f83baebe70bcdf70e29771e))
* influencer referral links with signup attribution ([#210](https://github.com/hackutd/harp/issues/210)) ([a4d52e3](https://github.com/hackutd/harp/commit/a4d52e3c4f114b9b12b015a268abeb0eabc208ec))


### Bug Fixes

* **portal:** lift the mobile tab bar off the home indicator ([#211](https://github.com/hackutd/harp/issues/211)) ([0ba4d66](https://github.com/hackutd/harp/commit/0ba4d6685c6a64642e3fc1e9e2d60e5884d25b99))

## [0.16.0](https://github.com/hackutd/harp/compare/v0.15.0...v0.16.0) (2026-10-06)


### Features

* applications over time chart on all applicants ([#205](https://github.com/hackutd/harp/issues/205)) ([fd70169](https://github.com/hackutd/harp/commit/fd7016994d626a6c9a9afea89329f7574d218d18))
* **db:** migrate hacker pack setting into a notion hacker link ([#194](https://github.com/hackutd/harp/issues/194)) ([ee66a3d](https://github.com/hackutd/harp/commit/ee66a3dee10a57a8b359bfd48fabac7e4a8cd3b3))
* editable ai percent and glass navbar mobile ([#198](https://github.com/hackutd/harp/issues/198)) ([32404b2](https://github.com/hackutd/harp/commit/32404b2e5605ce0e3965a1c10f4c99a38f971c23))
* gate decisions, close travel requests, rename sponsor tier ([#202](https://github.com/hackutd/harp/issues/202)) ([833ba14](https://github.com/hackutd/harp/commit/833ba14c04a4ed4f644f22ba33c3014757f9bcff))
* **mailer:** redesign emails with Zero Day banner layout ([#190](https://github.com/hackutd/harp/issues/190)) ([1eb569f](https://github.com/hackutd/harp/commit/1eb569fa397c7fdaaf7235d37d4405cd1ae4ef5e))
* reviewer sidebar redesign and staging PII scrub script ([#200](https://github.com/hackutd/harp/issues/200)) ([519c52e](https://github.com/hackutd/harp/commit/519c52e7f68b7aeb5a61e7d494c20fa44da5438c))
* rsvp and check-in visibility for applicants ([#204](https://github.com/hackutd/harp/issues/204)) ([e628764](https://github.com/hackutd/harp/commit/e62876406387b75e99193a2c84e36dccd2719f04))
* super admin full control over applications ([#203](https://github.com/hackutd/harp/issues/203)) ([858c69c](https://github.com/hackutd/harp/commit/858c69cd0b5733aad726a795a3b26bbda446557a))
* support multiple notion pages as hacker links ([#195](https://github.com/hackutd/harp/issues/195)) ([903bab4](https://github.com/hackutd/harp/commit/903bab4b2ef8f78855d7b1aa2eaa34f987bc4bfe))
* vitest test suite([#130](https://github.com/hackutd/harp/issues/130)) ([#146](https://github.com/hackutd/harp/issues/146)) ([74df86f](https://github.com/hackutd/harp/commit/74df86fc728adc978d8b4c41365b96c58ce7c6b5))


### Bug Fixes

* **auth:** request Google account selection after explicit logout ([#175](https://github.com/hackutd/harp/issues/175)) ([02f43d9](https://github.com/hackutd/harp/commit/02f43d9ecb5c3236d10df88cf719a499f5116e71))

## [0.15.0](https://github.com/hackutd/harp/compare/v0.14.0...v0.15.0) (2026-10-05)


### Features

* add drag drop for sponsor logos ([9cf6704](https://github.com/hackutd/harp/commit/9cf67048e4010f0df54a1b4702b7c85fccad119b))
* allow admin to edit votes ([b81cb72](https://github.com/hackutd/harp/commit/b81cb72fd2804565edd567c721de42e7d969c955))
* **auth:** relink users by email on staging ([#187](https://github.com/hackutd/harp/issues/187)) ([a6d0e61](https://github.com/hackutd/harp/commit/a6d0e61f72906016ecaa014f3ec28dbca6f27da5))
* exportable emails ([#174](https://github.com/hackutd/harp/issues/174)) ([387aa71](https://github.com/hackutd/harp/commit/387aa7198f09df6c04eaa2a0401cd894a92f145b))
* exportable emails (hackutd/harp[#174](https://github.com/hackutd/harp/issues/174)) ([efa52c8](https://github.com/hackutd/harp/commit/efa52c80a21585d743c2af319f3f55fc9d0330bb))
* **login:** restyle sign-in to match the Zero Day site ([f57cbc2](https://github.com/hackutd/harp/commit/f57cbc2450189f32b7ce171718d9962cf8bd519b))
* **portal:** add cyberpunk cursor set from zero-day ([2d9542c](https://github.com/hackutd/harp/commit/2d9542c23006634ec62791e653d767293d3fdc05))
* **portal:** add cyberpunk cursor set from zero-day ([f075368](https://github.com/hackutd/harp/commit/f0753686be0b8684c5d3c69bbc8ffab3bb3bff29))
* public endpoint for tracks ([#159](https://github.com/hackutd/harp/issues/159)) ([fd52190](https://github.com/hackutd/harp/commit/fd521904077a3c032c75a027f832d0c7144fe428))
* **public:** serve sponsor/track logos as cacheable URLs and downscale uploads ([9930649](https://github.com/hackutd/harp/commit/99306498e6aaec7791dd5593a016f17d472e4b15))
* restyle error page for ZERODAY ([8c0ab22](https://github.com/hackutd/harp/commit/8c0ab22e45622b8f5eb4fb243977bff4e752af2b))
* restyle error page for ZERODAY ([0b5736e](https://github.com/hackutd/harp/commit/0b5736ea2f112d9dcdf1736bac4339ae8aecbdc7))
* reviews leader board and ability to request more reviews ([372c1a4](https://github.com/hackutd/harp/commit/372c1a4afc3ea9545e5eb839890305adad99f5b6))
* **reviews:** add Priority badge for applications submitted by Oct 3 11:59pm CT ([#182](https://github.com/hackutd/harp/issues/182)) ([088e90d](https://github.com/hackutd/harp/commit/088e90d5537c19f860a793eb6a8345c46166d607))
* **reviews:** per-reviewer vote breakdown and travel yes rate on the leaderboard ([#181](https://github.com/hackutd/harp/issues/181)) ([dad8849](https://github.com/hackutd/harp/commit/dad88490f79d6bd680fbf32bd168560458373926))
* structured Cloud Logging access logs, trace correlation and Error Reporting events ([#164](https://github.com/hackutd/harp/issues/164)) ([ec8a91c](https://github.com/hackutd/harp/commit/ec8a91cdd876da156daca12c73c71ad556552a17))
* structured Cloud Logging access logs, trace correlation and Error Reporting events ([#164](https://github.com/hackutd/harp/issues/164)) ([69b1c73](https://github.com/hackutd/harp/commit/69b1c73278bf0a1092ef4fbdb7fb002da2d1a3e3))
* time to submit section on reviews ([805f03f](https://github.com/hackutd/harp/commit/805f03fd7e613c2be051b8b4cea3a70f8d9ee69d))
* track logo drag and drop ([86d04dd](https://github.com/hackutd/harp/commit/86d04dd9ab9866da44dc240e438756e670ff8505))


### Bug Fixes

* (sa): form unwanted scroll ([33819bc](https://github.com/hackutd/harp/commit/33819bc6889efb1c8e2f1378617c543071694fcf))
* a more balanced review process & confirmation dialogs ([#156](https://github.com/hackutd/harp/issues/156)) ([6602bba](https://github.com/hackutd/harp/commit/6602bba9c315d507bdffd759d560ff84af6e9e8e))
* allow for country code on phone number application ([6a1bc2e](https://github.com/hackutd/harp/commit/6a1bc2eb707950dd2b91f2e7d50ab6a210bfd949))
* application mobile view dropdown ([61e1d02](https://github.com/hackutd/harp/commit/61e1d02afb47301eaa2b959f0057f9d402de36ff))
* bug with email written and clicking sign in with google ([6fc0202](https://github.com/hackutd/harp/commit/6fc0202192677a72cdb29fa303c3e27f8fce71c0))
* **ci:** harden go mod download against proxy stream resets ([f4cff18](https://github.com/hackutd/harp/commit/f4cff181ac9e1d623ab26947e77ecf465247bb10))
* column width for all-applicants ([#188](https://github.com/hackutd/harp/issues/188)) ([e79c2ca](https://github.com/hackutd/harp/commit/e79c2ca22945bd920b15b25ac4b2e2c9b1164871))
* drop stale pending reviews and scope assignment toggle to super admins ([#161](https://github.com/hackutd/harp/issues/161)) ([a2a95bb](https://github.com/hackutd/harp/commit/a2a95bb44b332ff72f1bd577c19e8e6ace912e3f))
* drop stale pending reviews and scope assignment toggle to super admins ([#161](https://github.com/hackutd/harp/issues/161)) ([5575463](https://github.com/hackutd/harp/commit/55754636d2bd208d4cbc929bad751292402bef98))
* error messaging on applications ([#157](https://github.com/hackutd/harp/issues/157)) ([5d5aad4](https://github.com/hackutd/harp/commit/5d5aad4fb18aa3fe023792725b4fb20a0d583565))
* form validation issue ([0ae3edc](https://github.com/hackutd/harp/commit/0ae3edcce64f29a6481e2bfe7c22baa6c19457b3))
* frontend mobile UI issues with application summary ([6755710](https://github.com/hackutd/harp/commit/6755710e2334137bd3341ed11f695163165c0ac1))
* hide perfered name ([19f9aeb](https://github.com/hackutd/harp/commit/19f9aeba258621388b32cd63a8870309029a659b))
* hide PII from admins ([1983f8a](https://github.com/hackutd/harp/commit/1983f8a07e0c4accb119b52f984e962bac2fe291))
* mark decision emails sent per recipient after delivery, not before dispatch ([660fbbf](https://github.com/hackutd/harp/commit/660fbbf62c2d2ef0228908b8f4274adbfe186a4a))
* **notifications:** lease deliveries instead of marking sent on claim ([023d441](https://github.com/hackutd/harp/commit/023d44175f9ea7212513c229cac9090b554f0f50))
* **notifications:** lease deliveries instead of marking sent on claim ([#167](https://github.com/hackutd/harp/issues/167)) ([8e995db](https://github.com/hackutd/harp/commit/8e995db8926a8cca79f36f0426948bcd5d8b4c55))
* **notifications:** restrict push endpoints to known push services and bound dispatcher requests ([#153](https://github.com/hackutd/harp/issues/153)) ([18014b3](https://github.com/hackutd/harp/commit/18014b35308696326dfc58aaa28c9dee96ecc6f0))
* ordering issue on form ([851d461](https://github.com/hackutd/harp/commit/851d461fff057a7cfbc322733b21c983dd70a45a))
* phone number input ([75c4c2f](https://github.com/hackutd/harp/commit/75c4c2fcd7ef8d69fb5120a7467a1f7ea8a99caa))
* port bug fixes from hackutd-harp (check-in RSVP gate, decision emails, phone/draft/validation, mobile UI) ([#165](https://github.com/hackutd/harp/issues/165)) ([88245d8](https://github.com/hackutd/harp/commit/88245d818498cc28a9ab120cfee5bfd54b0dca87))
* **portal:** keep native cursors on admin and swap cursor-pointer hand ([d52d4e5](https://github.com/hackutd/harp/commit/d52d4e53a946c1b460819a36815d7ce5415e827e))
* **portal:** keep native cursors on admin and swap cursor-pointer hand ([edec8d9](https://github.com/hackutd/harp/commit/edec8d937851f5138b6e9b8a0f6a49632a8a0002))
* **portal:** reload stale tabs on any chunk load failure and offer reload on the error page ([3201851](https://github.com/hackutd/harp/commit/3201851081e0bdbf70c5d55446c198811c7361d3))
* **pwa:** stop precaching the shell and bundles so deploys do not strand open tabs ([168dcf1](https://github.com/hackutd/harp/commit/168dcf134241d70948bb41231fccfaec961092f4))
* **ratelimiter:** atomic fixed-window counting and explicit client-IP trust ([#155](https://github.com/hackutd/harp/issues/155)) ([e5f2a1d](https://github.com/hackutd/harp/commit/e5f2a1dbc38dd60a2311fa6e66d80b3b7fa9d1c7))
* required conditional check against application form ([571eb9f](https://github.com/hackutd/harp/commit/571eb9fb83d8656251a194b791cea8daebeb3ead))
* **reviews:** break workload ties at random so reviewers do not share identical queues ([6d8dbd9](https://github.com/hackutd/harp/commit/6d8dbd984ba18d0907fa6f860376f0084c502c18))
* **sa:** let the forms overview scroll ([b7b83f5](https://github.com/hackutd/harp/commit/b7b83f539667f6755e53d7cc7b158106c4ad52e1))
* spa cache issue on new deployments ([a7cc67e](https://github.com/hackutd/harp/commit/a7cc67eedbdff9eeefe2fbfa0e4f5e70b861b093))
* toggle if required a confirmed RSVP ([fa33e3c](https://github.com/hackutd/harp/commit/fa33e3c6b39fc1d476305529934c4038b4195e58))

## [0.14.0](https://github.com/hackutd/harp/compare/v0.13.0...v0.14.0) (2026-09-08)


### Features

* public endpoint for tracks ([#159](https://github.com/hackutd/harp/issues/159)) ([4228aef](https://github.com/hackutd/harp/commit/4228aefeb92f130c42b114c5612e28c18c548c65))


### Bug Fixes

* (sa): form unwanted scroll ([e216a57](https://github.com/hackutd/harp/commit/e216a57ee85175925565ed87c17960b1d5ee4519))
* a more balanced review process & confirmation dialogs ([#156](https://github.com/hackutd/harp/issues/156)) ([831806d](https://github.com/hackutd/harp/commit/831806d40248085e2401573020ce16ed5f197d20))
* error messaging on applications ([#157](https://github.com/hackutd/harp/issues/157)) ([72533ac](https://github.com/hackutd/harp/commit/72533acfa7073884e53c9dfbaf3271e37abff1b9))
* **notifications:** restrict push endpoints to known push services and bound dispatcher requests ([#153](https://github.com/hackutd/harp/issues/153)) ([9ca9dff](https://github.com/hackutd/harp/commit/9ca9dffe513669c2d355689a613faed4c95e7c94))
* **ratelimiter:** atomic fixed-window counting and explicit client-IP trust ([#155](https://github.com/hackutd/harp/issues/155)) ([dd215e6](https://github.com/hackutd/harp/commit/dd215e69f45b9a34eddddf81b086d12a8b3145ad))
* required conditional check against application form ([95030e0](https://github.com/hackutd/harp/commit/95030e07918e629bce96e23d8ab823f91001ed55))

## [0.13.0](https://github.com/hackutd/harp/compare/v0.12.0...v0.13.0) (2026-09-02)


### Features

* "Add to Home Screen" wording + "Get Notified" push dialog ([#142](https://github.com/hackutd/harp/issues/142)) ([db20740](https://github.com/hackutd/harp/commit/db20740136e4917f4252c849e1422f098939d6f9))
* auto-open install walkthrough on mobile browsers instead of toast ([#144](https://github.com/hackutd/harp/issues/144)) ([74598c5](https://github.com/hackutd/harp/commit/74598c58fe3ce771adaa667fe4c47b17f8ee3937))
* hide hacker information from admins ([#140](https://github.com/hackutd/harp/issues/140)) ([f9ec8d0](https://github.com/hackutd/harp/commit/f9ec8d09e6533372ab8a95ca1f3013047c50d513))
* install walkthrough slideshow + push notification dialog ([#138](https://github.com/hackutd/harp/issues/138)) ([67c84cc](https://github.com/hackutd/harp/commit/67c84cc7754d25f3cbfcfd44d186e1e11bb24eae))
* many frontend improvements & delete user ([#151](https://github.com/hackutd/harp/issues/151)) ([7bf35b0](https://github.com/hackutd/harp/commit/7bf35b0078d6f7930efdbcb31b5a7dd252e664b9))
* performance optimizations ([#149](https://github.com/hackutd/harp/issues/149)) ([ae11579](https://github.com/hackutd/harp/commit/ae115796032c1f1df0a55b8261ce12c4791a07b2))
* rsvp and travel ([#145](https://github.com/hackutd/harp/issues/145)) ([49ba0e8](https://github.com/hackutd/harp/commit/49ba0e892e90e61ae4dffd9134e18e71ec52dc19))
* superadmin-configurable Hacker Links shown as cards on hacker home ([#143](https://github.com/hackutd/harp/issues/143)) ([f3d6a1c](https://github.com/hackutd/harp/commit/f3d6a1c7cfd60f37cbb82efa97ed0c75fda94640))
* surface hacker meal group in portal UI ([#139](https://github.com/hackutd/harp/issues/139)) ([4a20ee8](https://github.com/hackutd/harp/commit/4a20ee82d79960ee24f0f46f7ef0e2dd11252c60))


### Bug Fixes

* key rate limiter by session user with per-IP fallback ([#152](https://github.com/hackutd/harp/issues/152)) ([cca2761](https://github.com/hackutd/harp/commit/cca2761f4e9f855ffbe9c60c2d0ae038da4378f0))

## [0.12.0](https://github.com/hackutd/harp/compare/v0.11.0...v0.12.0) (2026-08-27)


### Features

* custom legal links ([#136](https://github.com/hackutd/harp/issues/136)) ([0767a6d](https://github.com/hackutd/harp/commit/0767a6dd7cfdda67979f691995ff4e9aafbfc151))

## [0.11.0](https://github.com/hackutd/harp/compare/v0.10.0...v0.11.0) (2026-08-27)


### Features

* hide "is required" error text and lower answer text toward underline ([#132](https://github.com/hackutd/harp/issues/132)) ([54ab604](https://github.com/hackutd/harp/commit/54ab60498c9223d924267e97207db52df95b13bf))


### Bug Fixes

* debrand for adopters ([#133](https://github.com/hackutd/harp/issues/133)) ([a805705](https://github.com/hackutd/harp/commit/a8057052cc6cac4001f591555138fc2e1e1d5fbc))

## [0.10.0](https://github.com/hackutd/harp/compare/v0.9.0...v0.10.0) (2026-08-24)


### Features

* add admin-configurable Hacker Pack Notion embed page ([#104](https://github.com/hackutd/harp/issues/104)) ([33502d4](https://github.com/hackutd/harp/commit/33502d4913c7abdc43a79ca6e53728f4c71c7300))
* add mailer client - sendgrid & smtp ([#87](https://github.com/hackutd/harp/issues/87)) ([8fd268a](https://github.com/hackutd/harp/commit/8fd268a5d6242df1e3bbadfd7b9c3d078f6514f3))
* add marketing site and rename client/web to client/portal ([c394170](https://github.com/hackutd/harp/commit/c394170ff841348996ea671baaa19a84eff5614f))
* add points system for scan types with shop purchases ([#112](https://github.com/hackutd/harp/issues/112)) ([60a39b0](https://github.com/hackutd/harp/commit/60a39b0b73063f8287fbb30901b397bdbcdd4f52))
* application card homepage minor UI changes ([d73a78f](https://github.com/hackutd/harp/commit/d73a78f438607e68fb328a1446582d3da01b7d89))
* ci versioning ([53a86cf](https://github.com/hackutd/harp/commit/53a86cf1e2aa86680205b2445ab9b7c0aa7878df))
* complete mobile-first hacker-side redesign ([#89](https://github.com/hackutd/harp/issues/89)) ([49e1e7c](https://github.com/hackutd/harp/commit/49e1e7ca2653bb3bb6df2e40ff21e2b65b1914e7))
* confetti celebration UI on application submit and acceptance ([#106](https://github.com/hackutd/harp/issues/106)) ([478578b](https://github.com/hackutd/harp/commit/478578b2906536e77d9251d4d65a3784b252e262))
* configurable FAQs and new logo ([#102](https://github.com/hackutd/harp/issues/102)) ([53e2f59](https://github.com/hackutd/harp/commit/53e2f595c21fd0c5d108ee766daecc288f4bd993))
* convert race and ethnicity fields to dropdowns with the option of custom answers ([#108](https://github.com/hackutd/harp/issues/108)) ([d26887f](https://github.com/hackutd/harp/commit/d26887ff0e77b66599513fe33dacd392869995ad))
* emails for application decisions ([#128](https://github.com/hackutd/harp/issues/128)) ([e36311a](https://github.com/hackutd/harp/commit/e36311a7134c0aeff1c18322b14a6ac20bea1ec1))
* **FE:** admin side UI changes ([b5eb33a](https://github.com/hackutd/harp/commit/b5eb33ac7e41ea7f0ac62de13ebb4d218b5ab4f3))
* fix up the application process ([#100](https://github.com/hackutd/harp/issues/100)) ([4b329a3](https://github.com/hackutd/harp/commit/4b329a31bde6d05d106a507fe7fc113830aa82eb))
* make admin portal scan-only on mobile with back button ([68ec7ad](https://github.com/hackutd/harp/commit/68ec7ad08cb64844ebc77d88b3faf8e9762ee639))
* namespace resume storage per hackathon cycle ([7f3e483](https://github.com/hackutd/harp/commit/7f3e48374337139c51b3b9344266df51df07d302))
* **onboarding:** install prompt, push notification prompt, and schedule tip ([#119](https://github.com/hackutd/harp/issues/119)) ([36f1149](https://github.com/hackutd/harp/commit/36f1149c431e2e5b0d5db6022b3955bdb9201f75))
* rebalance scan stats ([#83](https://github.com/hackutd/harp/issues/83)) ([2c77392](https://github.com/hackutd/harp/commit/2c773920b943f63bdeb622a99b900b4f17a329db))
* replace all loading spinners with skeleton UI and pulse buttons ([#124](https://github.com/hackutd/harp/issues/124)) ([5d2a0ef](https://github.com/hackutd/harp/commit/5d2a0efe1a52818f06d8ff37e833b81c3769cf4a))
* superadmin-managed hackathon identity and date settings with onboarding form ([#125](https://github.com/hackutd/harp/issues/125)) ([b469507](https://github.com/hackutd/harp/commit/b4695072dd3d195d9b671673c99bb7a4d7fd2b04))
* walk-in queue for hackathon day check-in ([#88](https://github.com/hackutd/harp/issues/88)) ([9520d75](https://github.com/hackutd/harp/commit/9520d75ee7ee8e6d01772deb989ebd3ed8106af4))


### Bug Fixes

* add UI fixes on application status page ([6ece9e5](https://github.com/hackutd/harp/commit/6ece9e55df91720bad5b6a7c70cd76aad642f3f1))
* added single delete ([#127](https://github.com/hackutd/harp/issues/127)) ([47ff468](https://github.com/hackutd/harp/commit/47ff468aaaf4468084e06bf610510e8cfb385fc9))
* centeralize time with UTC and client side timezone veiws ([#105](https://github.com/hackutd/harp/issues/105)) ([502716d](https://github.com/hackutd/harp/commit/502716d8ee17ff797e2acd8476e5c2fcc88fb4c1))
* component's don't unmount on filter change when filter = 0 ([#126](https://github.com/hackutd/harp/issues/126)) ([cff8eeb](https://github.com/hackutd/harp/commit/cff8eeb32e1b6b027d2711062525d6c8419a19dc))
* delete button color ([#123](https://github.com/hackutd/harp/issues/123)) ([d201fd7](https://github.com/hackutd/harp/commit/d201fd7b6629c716405070b1aecfccd0acb02cdb))
* desktop contact button is a dead click ([#122](https://github.com/hackutd/harp/issues/122)) ([72ddb21](https://github.com/hackutd/harp/commit/72ddb21523a854b33a9b0b0cf4b13933d049b1a8))
* Improve dropdown selection for mobile ([#115](https://github.com/hackutd/harp/issues/115)) ([49d97d2](https://github.com/hackutd/harp/commit/49d97d25ce2e626d8c01c99d7d0c5b3326d3a6e0))
* **marketing:** pin Vercel framework preset to nextjs ([b2a0846](https://github.com/hackutd/harp/commit/b2a084654a50b918aaeaa47c3ece62010c2a632a))
* **marketing:** run next typegen before tsc in typecheck ([1df6388](https://github.com/hackutd/harp/commit/1df6388c51ec919621dd1a8c4e432302f1be5b72))
* **marketing:** warn of public endpoint caching data ([813817f](https://github.com/hackutd/harp/commit/813817f0cb2bd6d64deb9f80f608ef9dd166da62))
* migrate react-router to v8 and patch postcss advisory ([#113](https://github.com/hackutd/harp/issues/113)) ([84c12fb](https://github.com/hackutd/harp/commit/84c12fb7808fbc9d0b0dd900fdaa165ee0628079))
* migrations and add migration ci checks ([3fc2ebe](https://github.com/hackutd/harp/commit/3fc2ebe70b5cf9e5c601e4739a48f462d821b215))
* **portal:** remove hardcoded event name from hacker-facing copy ([42d1d00](https://github.com/hackutd/harp/commit/42d1d00ac59587b8d0f265e3a8dbbb7c33b246f9))
* regenerate lockfile with missing [@emnapi](https://github.com/emnapi) entries ([6f5e182](https://github.com/hackutd/harp/commit/6f5e18214a928eb9b6f04d7f75af843bd23582b1))
* remove confusing mailto: in task gen-vapid script ([5ba2278](https://github.com/hackutd/harp/commit/5ba2278198a6cb37893e82fcac6c5851e1197691))
* small_UI_tweaks ([#121](https://github.com/hackutd/harp/issues/121)) ([ca5d302](https://github.com/hackutd/harp/commit/ca5d302b80e73e726a50c2fa621f96f6e75a3bc1))
* **UI:** reset hackathon UI changes ([ba0e9ee](https://github.com/hackutd/harp/commit/ba0e9eebde6d14ad12349d62d4455a1389e8b295))

## 0.9.0 (2026-06-21)

This release consolidates all previous work under a pre-1.0 version line.

### Features

* add application stats to the all applicants page ([3b879fe](https://github.com/hackutd/harp/commit/3b879fe7748d55fe54125592ca030b8cfb14c408))
* Add applications stats and applicant specific cards ([38a50ed](https://github.com/hackutd/harp/commit/38a50ed92025731f1056e7299c3ad47f7a4b59dd))
* add automation workflow ([7ea95a5](https://github.com/hackutd/harp/commit/7ea95a5285da795c2775ffbcd22be22067405f1a))
* add completed view + endpoints ([fbf75ec](https://github.com/hackutd/harp/commit/fbf75eca47106e33dba35e7a24f95019fbe4f194))
* add conventional commits githook ([4970559](https://github.com/hackutd/harp/commit/4970559aa71470a437ea40c8496a2570622b59fb))
* add databse seeding func. ([38b809f](https://github.com/hackutd/harp/commit/38b809f893584e54172eadeea83f8ad64514b0ad))
* add GET endpoints for pending reviews and reviews by application ([c47694e](https://github.com/hackutd/harp/commit/c47694e21ffc1f5dc5569430bd7370bd3ac2a2f1))
* add prettier for consistent frontend code formatting ([59fc483](https://github.com/hackutd/harp/commit/59fc4838cc2b2d2c359280122042d1a46c61aa90))
* add prettier for consistent frontend code formatting ([31ec718](https://github.com/hackutd/harp/commit/31ec71842c0f25f455ce039f629806643e573212))
* add SPA handler ([fc1fd35](https://github.com/hackutd/harp/commit/fc1fd35e9884a33fc1e5bc98bd8424ca6b4abe4e))
* **api:** add scan handlers, tests, and fix route prefixes ([b221351](https://github.com/hackutd/harp/commit/b2213511e888320040ffcb636f48760fdd825b91))
* applications store with getOrCreateApplicationHanlder ([3bef31b](https://github.com/hackutd/harp/commit/3bef31b27e746209be6718a55af8fc53af577418))
* BE implement batch assign reviews and next review endpoints ([480fa06](https://github.com/hackutd/harp/commit/480fa06ea287933d19c596b2a1dd128dae020c69))
* **client:** update review assignment toast with instructions ([00ece7e](https://github.com/hackutd/harp/commit/00ece7ef0a108e5de31abb9e7902035268a3c726))
* consolidate env ([4cdb4fd](https://github.com/hackutd/harp/commit/4cdb4fdced4f1b9a00d966ad467c9d288ea98ead))
* consume hacker application endpoints for creating + editing + submitting. Implementation is not that nice it was vibecoded will likely need to refactor a lot of FE. ([e326962](https://github.com/hackutd/harp/commit/e326962002604d1dd2553c0b276d6c322d97fe51))
* convenience changes ([7fba065](https://github.com/hackutd/harp/commit/7fba06554d6bc0a6df2a8b8b1d261abd6f1d768a))
* create application toggle button in SuperAdmin settings panel [#10](https://github.com/hackutd/harp/issues/10) ([89f5327](https://github.com/hackutd/harp/commit/89f53279d035067aab4ee7f6595614a37f39f5b3))
* cursor pagination for admin view of all applciations ([e8db610](https://github.com/hackutd/harp/commit/e8db6104fe62dda435d8d9ac11c74768a040cb8c))
* **db:** add scans table and scan type settings migrations ([77310f1](https://github.com/hackutd/harp/commit/77310f1495944caa127127b2871eeb5c63c289c9))
* dockerfile ([ad8fdba](https://github.com/hackutd/harp/commit/ad8fdba73bda1d45a7e70ef0ca40be00716a14a6))
* expanded view for grading applications, added shortcuts for easy navigation. there is a BUG with accepting with shortcuts and saving the notes ([087291f](https://github.com/hackutd/harp/commit/087291f787435dd8b24fc68207b8e17ccc61a351))
* FE implementation of assigning review for admin ([237c7f2](https://github.com/hackutd/harp/commit/237c7f2e2c11b5f870f5769caebfe685a2c6d357))
* implement get application on admin side to view specific applications. ([434010e](https://github.com/hackutd/harp/commit/434010ebf846d4a45eeeaed1202bec8e6862a5bc))
* implement lazy loading pages ([76ea9de](https://github.com/hackutd/harp/commit/76ea9de234152dfebea75860452798acad453ab1))
* implement query applicant emails by status (ref [#6](https://github.com/hackutd/harp/issues/6)) tests not finished ([abc7ed4](https://github.com/hackutd/harp/commit/abc7ed4baae8b06c213714bc19d5a6f36ffe70a7))
* implement super admin set applciation status endpoint ([e2c98b1](https://github.com/hackutd/harp/commit/e2c98b1fefd52acc19a8ee34bb58492d1e7d916a))
* migrate lots of needed tables and implement get and set for reviews per application ([3d80721](https://github.com/hackutd/harp/commit/3d8072119d97e019a5cf9baf02b25ff9405aeb07))
* notes + review casting votes ([6f5ac39](https://github.com/hackutd/harp/commit/6f5ac39d5f27489b3f3acd44ace7deb0f287f317))
* o(1) scan stats, for future FE polling ([7ef5444](https://github.com/hackutd/harp/commit/7ef5444090f41c21d5c3958515928ec1d0b65c66))
* query to grab applicant emails by status ([4f53342](https://github.com/hackutd/harp/commit/4f533427b2382a30b9a2c679cb5bc97023b9d872))
* release please script ([6a02b08](https://github.com/hackutd/harp/commit/6a02b083c9d9b840bbf112ef7a16a5747bf6805f))
* release please script ([d0d07d3](https://github.com/hackutd/harp/commit/d0d07d3cffd8d2c061b4d5a95cea79418879bfe9))
* **settings:** implement review_assignments toggle ([7efc2af](https://github.com/hackutd/harp/commit/7efc2af9731f45979bb64b6a4253aa55e4defd7c))
* **store:** add scans store, types, and settings methods ([ca65af8](https://github.com/hackutd/harp/commit/ca65af8aec28c16c7a27aaecb581e8e485f989e0))
* submit applications handler + add additional fields for applciations ([b80f47a](https://github.com/hackutd/harp/commit/b80f47a8411625c1aecc61e9e038ef753f79e110))
* superadmin settings dialog UI ([7a5800f](https://github.com/hackutd/harp/commit/7a5800f4e290ca800e0f7c9234b191e1adbab8e4))
* UI for setting short answer questions ([4454738](https://github.com/hackutd/harp/commit/4454738d6491a48dcdccc6042d4b670169f01663))
* update/patch applications ([c91c4e4](https://github.com/hackutd/harp/commit/c91c4e4d6587ebfb79de6894a10febfa5c238edb))
* update api version automatically ([60cc395](https://github.com/hackutd/harp/commit/60cc395060a93cd7d9595d4aace28140c4912d11))

### Bug Fixes

* /auth routing causing issues with super tokens and oauth ([6a1213f](https://github.com/hackutd/harp/commit/6a1213f5eec146dd374438337927cd34815dcc5b))
* abort stale requests and recycle db connections to prevent 500s ([0ef08e7](https://github.com/hackutd/harp/commit/0ef08e72c0eafbba5e9d237e1d9458d3001e8bcb))
* add main func for build testing CI ([0ec6c50](https://github.com/hackutd/harp/commit/0ec6c50996d6b3b5cefff782ff19278ea266c66b))
* add return, remove redundant if, add swagger docs. resolves [#6](https://github.com/hackutd/harp/issues/6) ([5423da5](https://github.com/hackutd/harp/commit/5423da5a59c0de8e4c988adfe48df5c2244bd66b))
* add updateReviewPage hook to automatically reload page on clicking ([84aaa6e](https://github.com/hackutd/harp/commit/84aaa6e2fa41bdb738da61daf54b7839e5e812ad))
* add updateReviewPage hook to automatically reload page on clicking ([7bfe827](https://github.com/hackutd/harp/commit/7bfe8274358ede61d879d05b12758fe413c350c3))
* auto udpating sem. version for api ([4002c0b](https://github.com/hackutd/harp/commit/4002c0bc6a89834e59fdfafc5789ea2ac544a514))
* automations versioning ([641935b](https://github.com/hackutd/harp/commit/641935b44fb480b6bc2dc74171c27fde6b756ebe))
* bug with removing already completed review & some race conditions ([4f404de](https://github.com/hackutd/harp/commit/4f404de589963b8dc3aaf7b091051919bae3baa5))
* change from path query to url query. test. closes [#6](https://github.com/hackutd/harp/issues/6) ([478ff16](https://github.com/hackutd/harp/commit/478ff16d8a91dc2a700f83f9d4be2cf175ecc100))
* empty string placeholder in DB by adding validation tags ([a464b61](https://github.com/hackutd/harp/commit/a464b612e683128a4d6a5d0b47f20ee7bbc22bfa))
* eslint error. closes [#10](https://github.com/hackutd/harp/issues/10) ([5c2896f](https://github.com/hackutd/harp/commit/5c2896f6a02d37103ce853ea2562fec6c6551497))
* lint issues ([11487f8](https://github.com/hackutd/harp/commit/11487f807117076c51c0e15a57f910bffe075bc9))
* logging config for GCP ([3e58b17](https://github.com/hackutd/harp/commit/3e58b17694d2677de25d9544b177ef0f0ff295d9))
* remove unused exp field from mailConfig ([d45fe1d](https://github.com/hackutd/harp/commit/d45fe1d0dd590f166fb683f08105e4408ec6c656))
* remove unused tokenConfig type and token field ([2dc16e0](https://github.com/hackutd/harp/commit/2dc16e05d45056803b33eaa5cfac63afa1b6def3))
* reroute /admin to /admin/applications ([63f1472](https://github.com/hackutd/harp/commit/63f1472388d22242841a08b9c1c0a1e7d23ee415))
* route auth and review endpoints through centralized API client ([9ee5db1](https://github.com/hackutd/harp/commit/9ee5db16c6739a4d02f136b5a5595da318361b63))
* routing for /auth supertokens config for swagger ([337ed04](https://github.com/hackutd/harp/commit/337ed046c7856e844beee5e1d55c44dd8f2a842a))
* **store:** backfill review assignment settings for admins ([74728a8](https://github.com/hackutd/harp/commit/74728a8499329ca4b68a6a19d07dac706d63aa91))
* **store:** make user creation and settings update atomic ([a783e67](https://github.com/hackutd/harp/commit/a783e67210b092c3e89062b91b780b8a4b63df03))
* **store:** persist disabled state for unknown admin IDs ([e58674f](https://github.com/hackutd/harp/commit/e58674fbfa4799b4b0d7454b40ed22b5c5d2db91))
* switch to pgx driver for Neon DB compatibility ([4afdfe0](https://github.com/hackutd/harp/commit/4afdfe0f417a5d1d33f0f15f29f569b36646f63f))
* testing auto updating semver HOPE THIS WORKS ([34892fc](https://github.com/hackutd/harp/commit/34892fcfa02bbba2887dd842fa2edae838e39230))
* update changelog grep to match release-please bracket format ([f91795c](https://github.com/hackutd/harp/commit/f91795c15f8be54623bfabb0ed46169d568e745b))
* use direct type conversion instead of struct literals ([7cb887e](https://github.com/hackutd/harp/commit/7cb887e560990635e6513612a0fb06df3b36217e))
