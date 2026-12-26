## 27 Dec 2026, AI-12: delete a kept version

- Additive: `DELETE /rooms/versions/{versionId}` deletes one version and answers with the versions that are left (`RedesignVersionList`, unchanged). Its links and sends stop, and its files go after the retention grace. 409 `INVALID_STATE` with `details.reason` `original`, `approved`, `published` or `under_review`. 404 while saving and sharing is off. A repeated delete answers the same.
