# ALR-043 diagnostic status

## Verified in the available worktree

The investigation branch starts at Nagami fork main commit 12f6f99, which includes ALR-042. The three requested local package folders are absent from C:\Projects\NagamiNapoliMVP-ALR039\assets. Their matching folders are also absent from C:\Projects\AzurLaneResearch\raw and extracted. No MOC3, model3, texture or motion data for these skins was available to inspect.

The viewer builds its Idle Pose pills from motion groups matching /^idle\d*$/ in js/main.js (populateAnimationsList). startAnimation sends these groups to nagamiController.setIdleVariant. For other motion groups it consults poseForAction and, when a pose index is returned, calls changeIdleIndex before triggering the action. These facts describe current code paths. They do not establish whether any of the three models has a supported alternate pose, whether a non-idleN action should be exposed as a pose control, or whether the existing controls are sufficient for each model.

The viewer has a high-precision clipping mask option, compatibility hooks for inverted masks, a custom Drawable-color shader installer that is currently not enabled, and controller-managed model updates followed by focus-parameter application. Their presence alone does not establish a defect or connect them to the reported Argus artifacts. No renderer, mask, Drawable visibility, opacity, parameter, Animator, states, physics, motion-order or screenshot behavior for the named skins was confirmed.

## Diagnostic helper

tools/alr043-browser-diagnostic.js is a read-only DevTools-console helper for a local viewer where the three JP packages are already installed. It loads only the named packages, collects their model3 references, Animator/states summaries, motion groups, controller pose mappings, and current Cubism parameter/Drawable diagnostics. It suppresses viewer voice playback while switching packages and attempts to restore the originally selected skin. It does not write or download resources.

Run py run_local.py, open the viewer in Edge, open DevTools Console, and paste the helper source. Keep the concise output local because Drawable and parameter IDs come from proprietary model data. To compare parameter and Drawable state around a specific eye or mouth clip, use the existing Animations panel to play that clip and run window.alr043Snapshot("before") and window.alr043Snapshot("after") at the desired times. Use a motion already present in that skin's motion list. Compare controllerPoseMappings against idleUiGroups to determine whether the controller recognizes an alternate pose that the UI does not expose.

## Current conclusion

No runtime change is justified from the available evidence. The reported Argus blink, mouth, water/Manjuu and body visuals cannot be classified as a renderer defect, a source-model issue, or an intentional Drawable without the corresponding local files and browser reproduction. The supported alternate pose mappings for Argus, Golden Hind and Mogador are also unknown. Do not change mask flags, hide a Drawable, or expand pose selection based only on the current generic UI logic.
