# ALR-045 Golden Hind Spine partner probe

## Scope and source

This bounded follow-up to ALR-044 checks only Golden Hind JP partner key 9600033. No Spine renderer was implemented and no game asset was copied into Git.

Metadata source queried on 2026-12-20:

https://data.nagami.moe/live2d/JP/l2d_mapping.json

The Golden Hind record (jinluhao_3, skin 9600032) contains:

    "changeSkin": {
      "kind": "change",
      "next": "9600033",
      "transition": "changeBlack",
      "partner": { "viewer": "spine", "key": "9600033" }
    }

This confirms the intended handoff contract and exact partner identifier.

## Evidence

| Check | Result |
| --- | --- |
| Local path matching 9600033 | Not found |
| Golden Hind local package | Present, Live2D only |
| data.nagami.moe/skins/9600033.json | HTTP 404 |
| data.nagami.moe/live2d/JP/9600033.json | HTTP 404 |
| data.nagami.moe/voices/JP/9600033.json | HTTP 200, voice dictionary only |
| Spine skeleton, atlas and image files | Not available for inspection |
| Spine version field | Unknown |
| Existing Nagami standalone Spine runtime or local partner loader | Not found in checked bundle |

Golden Hind contains MOC3, model3, physics3, Animator, states and motions, with no partner package. The voice response cannot establish a renderable Spine package.

## Autonomous playback requirements

Offline playback requires the partner skeleton, atlas and referenced images, exact Spine format/runtime version, a compatible licensed runtime, a loader, and lifecycle integration for the metadata handoff. None of these partner-specific inputs were available. The existing Live2D viewer cannot satisfy this by replaying change_in or change_out.

## Decision

NO-GO for autonomous Spine playback at this time. The only confirmed fact is the JP metadata handoff to 9600033. No verified local or checked Nagami source package provides file structure, Spine version, dependencies or render compatibility.

Next step is to locate an owner-authorized local partner package, record its manifest and version without committing files, then test it with a separately licensed compatible runtime. If none exists, keep the handoff documented as unsupported.
