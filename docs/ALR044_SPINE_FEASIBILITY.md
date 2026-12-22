# ALR-044 Spine feasibility

This note records the bounded check of alternate-form metadata for four JP skins. It does not implement or bundle a Spine renderer. Game resources remained in the owner's local ignored asset directory.

## Confirmed metadata

The JP catalog at https://data.nagami.moe/live2d/JP/l2d_mapping.json marks these handoffs with changeSkin.partner.viewer "spine".

| Live2D skin | Skin ID | Partner key |
| --- | ---: | ---: |
| Golden Hind, The Pale Phantom's Smile (jinluhao_3) | 9600032 | 9600033 |
| Mogador, Diving for Desire (mojiaduoer_4) | 901073 | 901074 |
| Yorktown II, An Evening's Companionship (yuekechengii_3) | 107102 | 107103 |
| Chien Wu, Dressed for Just Tonight (jianwu_2) | 503011 | 503012 |

Partner IDs are absent from the JP Live2D skin list. Checked skin and JP Live2D JSON paths returned no partner model records. JP voice paths returned dictionaries, which only proves voice metadata exists.

## Local and runtime findings

The four primary Live2D packages were present locally. No directory matching any partner ID was found. They contain MOC3, model, physics, Animator, states and motion files, but no Spine skeleton, atlas or texture package.

Nagami's handoff code recognizes partner.viewer "spine" and a partner key. The checked viewer bundle contained no standalone Spine renderer, runtime or offline partner loader. change_in and change_out are ordinary non-looping Live2D clips and do not select a persistent partner view.

## Conclusion

The metadata establishes an application-level handoff to a separate Spine representation. It does not establish a downloadable package, file format or Spine runtime version. Result: PARTIAL GO for metadata and provenance checks, and NO-GO for implementing or rendering the Spine partner until one real partner package and a compatible licensed runtime are identified.

Next bounded step is to locate the owner-installed package for partner 9600033, record its file inventory and version metadata, then perform a separate offline smoke test.
