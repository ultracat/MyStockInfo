# AGPL-3.0 additional permission — Google Play services

[한국어](LICENSE-EXCEPTION.md)

The copyright holder of MyStock grants the following additional permission under section 7 of [`LICENSE`](LICENSE)
(GNU Affero General Public License version 3). The text of `LICENSE` is not changed; this permission is added on top of it.
The Korean version is the original; if the two differ, the Korean version applies.

> If you distribute this program (or a modified version of it) combined or linked with the Google Play services libraries
> (libraries in the `com.google.android.gms` packages, such as `play-services-auth`), you are additionally permitted to
> distribute that combination even though those libraries are not provided under the terms of the GNU Affero General
> Public License. You are not required to release the Corresponding Source of those libraries. This permission does not
> apply to those libraries themselves, and the rest of this program remains under the terms of the GNU Affero General
> Public License version 3.

- **Why**: the Android app (`mobile/`) uses Google Play services' `play-services-auth` to obtain read access to Google Sheets
  (Android's standard Google permission screen). That library is not open source; it is provided under Google's SDK license.
- **Anyone distributing a modified version** may keep or remove this additional permission (section 7). If removed, that version
  cannot be distributed combined with Google Play services.
- Through the rights received under the [Contributor License Agreement (CLA)](CLA.en.md), this permission also covers contributed code.
- This is not legal advice.

Effective date: 2026-12-22
