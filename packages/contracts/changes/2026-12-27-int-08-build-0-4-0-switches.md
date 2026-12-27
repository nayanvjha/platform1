## 27 Dec 2026: INT-08 FR-2, the feature list an installed 0.4.0 app reads

- Fix: `GET /app/features` answers a request without `x-tatva-client-features` with the 102 switch
  names app 0.4.0 knows (`FLAGS_BUILD_0_4_0_READS`, taken from the commit that build was made from).
  It answered 111 before; nine of them made a new install refuse the whole list until its first
  update. A client that sends the header without `open_flags` still gets the 111, and one that sends
  `open_flags` every name.
