<p align="center">
  <a href="http://nestjs.com/" target="blank"><img src="https://nestjs.com/img/logo-small.svg" width="200" alt="Nest Logo" /></a>
</p>

[circleci-image]: https://img.shields.io/circleci/build/github/nestjs/nest/master?token=abc123def456
[circleci-url]: https://circleci.com/gh/nestjs/nest

  <p align="center">A progressive <a href="http://nodejs.org" target="_blank">Node.js</a> framework for building efficient and scalable server-side applications.</p>
    <p align="center">
<a href="https://www.npmjs.com/~nestjscore" target="_blank"><img src="https://img.shields.io/npm/v/@nestjs/core.svg" alt="NPM Version" /></a>
<a href="https://www.npmjs.com/~nestjscore" target="_blank"><img src="https://img.shields.io/npm/l/@nestjs/core.svg" alt="Package License" /></a>
<a href="https://www.npmjs.com/~nestjscore" target="_blank"><img src="https://img.shields.io/npm/dm/@nestjs/common.svg" alt="NPM Downloads" /></a>
<a href="https://circleci.com/gh/nestjs/nest" target="_blank"><img src="https://img.shields.io/circleci/build/github/nestjs/nest/master" alt="CircleCI" /></a>
<a href="https://coveralls.io/github/nestjs/nest?branch=master" target="_blank"><img src="https://coveralls.io/repos/github/nestjs/nest/badge.svg?branch=master#9" alt="Coverage" /></a>
<a href="https://discord.gg/G7Qnnhy" target="_blank"><img src="https://img.shields.io/badge/discord-online-brightgreen.svg" alt="Discord"/></a>
<a href="https://opencollective.com/nest#backer" target="_blank"><img src="https://opencollective.com/nest/backers/badge.svg" alt="Backers on Open Collective" /></a>
<a href="https://opencollective.com/nest#sponsor" target="_blank"><img src="https://opencollective.com/nest/sponsors/badge.svg" alt="Sponsors on Open Collective" /></a>
  <a href="https://paypal.me/kamilmysliwiec" target="_blank"><img src="https://img.shields.io/badge/Donate-PayPal-ff3f59.svg"/></a>
    <a href="https://opencollective.com/nest#sponsor"  target="_blank"><img src="https://img.shields.io/badge/Support%20us-Open%20Collective-41B883.svg" alt="Support us"></a>
  <a href="https://twitter.com/nestframework" target="_blank"><img src="https://img.shields.io/twitter/follow/nestframework.svg?style=social&label=Follow"></a>
</p>
  <!--[![Backers on Open Collective](https://opencollective.com/nest/backers/badge.svg)](https://opencollective.com/nest#backer)
  [![Sponsors on Open Collective](https://opencollective.com/nest/sponsors/badge.svg)](https://opencollective.com/nest#sponsor)-->

## Description

[Nest](https://github.com/nestjs/nest) framework TypeScript starter repository.

## Installation

```bash
$ npm install
```

## Running the app

```bash
# development
$ npm run start

# watch mode
$ npm run start:dev

# production mode
$ npm run start:prod
```

## Test

````bash
# unit tests
$ npm run test
# Shiffa (Clinic Management Backend)

A NestJS-based backend for clinic/medical management — appointments, patients, doctors, clinics, prescriptions, medical records and related services.

This repository contains the API server (NestJS + TypeORM) used during development of the Shiffa platform.

## Quick overview

- Framework: NestJS (TypeScript)
- ORM: TypeORM (v0.3+ expected)
- DB: PostgreSQL (used in app configuration)

## What's included

- Core domains: Users, Patients, Doctors, Clinics, Appointments, Prescriptions, Medical Records, Documents
- Example modules: auth, otp, user, patient, doctor, clinic, appointment, prescription, medical_document
- Multiple TypeORM connections configured (see `AppModule`) and `autoLoadEntities` is enabled for convenience

## Prerequisites

- Node.js 18+ recommended
- npm or yarn
- PostgreSQL running (local or remote)

## Required environment variables

Create a `.env` file at the project root (or provide values through your environment). Common variables used by this project include:

- DB_HOST, DB_PORT, DB_USERNAME, DB_PASSWORD, DB_NAME
- GLOBAL_DB_HOST, GLOBAL_DB_PORT, GLOBAL_DB_USERNAME, GLOBAL_DB_PASSWORD, GLOBAL_DB_NAME (for second connection)
- ACCESS_TOKEN_SECRET, REFRESH_TOKEN_SECRET
- REDIS_URL (if using Redis module)

Refer to the `TypeOrmModule.forRootAsync` usage in `src/app.module.ts` for the exact env keys used.

## Setup (Windows PowerShell)

Open a PowerShell terminal in the repository root and run:

```powershell
# install dependencies
npm install

# create .env from template (example)
copy .env.example .env

# start in development mode (with hot reload)
npm run start:dev
````

Notes:

- If using Docker/Postgres locally, ensure the DB connection values in `.env` match the container settings.
- `synchronize: true` is enabled for quick dev iteration — avoid enabling in production.

## Database & Migrations

- The project currently uses `autoLoadEntities` and `synchronize: true` for development convenience.
- For production-ready deployments, switch off `synchronize` and use TypeORM migrations instead.

## Running tests

```powershell
# unit tests
npm run test

# e2e tests
npm run test:e2e

# coverage
npm run test:cov
```

## Seed Testing Accounts

For full end-to-end testing with the comprehensive seed dataset, use:

- `scripts/seed-everything.ts` (seed script)
- `scripts/README-seed-everything-testing.md` (testing guide with all seeded accounts)

## Development notes / current status

- A number of repositories in the codebase were created as thin wrapper classes around TypeORM repositories. TypeORM v0.3+ changed repository patterns — ensure modules import `TypeOrmModule.forFeature([YourEntity])` and register providers properly. Avoid deprecated `@EntityRepository()` usage.
- Several entity files exist under `src/**/entity`. An audit (in the project todo list) is in progress to standardize entity base classes and relationships.
- The `auth` flow uses OTP and JWT cookies. Check `src/auth` and `src/otp` for details.

## Contributing

1. Create an issue describing the change.
2. Create a feature branch named `feature/your-topic`.
3. Open a PR against the `MrMH` branch.

Please follow existing TypeScript style and lint rules (if enabled). Add unit tests for new behavior.

## Useful commands

```powershell
# start dev server
npm run start:dev

# build
npm run build

# run lint (if configured)
npm run lint
```

## Contacts

- Repo owner: MOHAMEDHAMIDANI

## License

This project is available under the MIT License — see `LICENSE`.

---

If you want, I can also:

- generate a `LICENSE` file for the repository (MIT),
- add a `CONTRIBUTING.md` template,
- create a `.env.example` with the expected env keys,
- add a short developer checklist to the README.
