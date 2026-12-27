## 27 Dec 2026: PT-06, search over boards and counts of looser searches

- New `POST /boards/search` (`BoardsSearchBody`, `BoardsSearchResult`): boards the member may open
  whose items say the words, by note, title, section or what was liked.
- New `POST /ideas/search/counts` and `POST /studio/find/counts` (`IdeasSearchCountsBody`,
  `StudioFindCountsBody`, `SearchCounts`): how many results each looser search would give, for
  "Remove Pune to see 24 more".
- `StudioSearchBody.count_only` (optional): the same answer with no designs in it, for one looser
  search. Requests without it are unchanged.
- The three new routes answer 404 while `mvx_search_v2` is off. No existing answer changed.
- `scope_chips` for the `ideas` scope now carries `words` on a budget chip when an amount or a word
  named the band; the key already existed.
