# ALR-051 unmatched installed groups — superseded by ALR-052

This inventory described the older 3,944-row `ship_data_statistics.json` snapshot. ALR-052 checked the current Nagami JP `ships.json` directly and restored all ten IDs below. See [ALR052_JP_METADATA_RECOVERY.md](ALR052_JP_METADATA_RECOVERY.md) for current names and metadata.

At ALR-051, the local Dock contained 165 ship groups. That older JP source had no record whose `id` started with these ten installed `shipId` values. Exact ID and prefix checks were performed against all 3,944 source records.

| shipId | local display name | result |
| --- | --- | --- |
| 30409 | Azuchi - Testing Courage in Crimson | absent from source |
| 10720 | Bennington - Sunshine Chaser | absent from source |
| 81801 | Cherbourg - What's Inside the Bear | absent from source |
| 40507 | Götz von Berlichingen - Rapture Beneath the Blood Moon | absent from source |
| 80110 | Le Fantasque - Fantastic Cinderella | absent from source |
| 960017 | Merkuriy - Envoy Angel of Love | absent from source |
| 70213 | Molotov - A Vacation Worth Every Last Point | absent from source |
| 80504 | Normandie - Who Shall be Conquered Tonight? | absent from source |
| 960019 | Selimiye - Seer in a Bind | absent from source |
| 40815 | U-2501 - Treasure Behind the Water Curtain | absent from source |

This is a historical snapshot only. Current coverage is 165/165 after ALR-052.
