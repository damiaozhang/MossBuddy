import {hasPack} from '../dist/app/src/data/local.mjs'
import {communityAvailable} from '../dist/app/src/data/augments.mjs'
import {veyra} from '../dist/app/src/data/match.mjs'
if(!hasPack||!communityAvailable||!veyra)throw Error('Full integration tests require the complete optional local pack, reference database and sidecar.')
