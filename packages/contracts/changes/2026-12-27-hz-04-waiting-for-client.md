## 27 Dec 2026: HZ-04 section 6, "Waiting for client" in the portfolio list

- Additive: `GET /professionals/me/portfolio-consents` (`PortfolioConsentWaitingList`): the
  professional's portfolio projects whose client has not answered yet and whose photos and words are
  still what was asked. `GET /professionals/me/portfolio-projects`, which installed apps read
  strictly, is unchanged. No names, only the project and the time of asking.
