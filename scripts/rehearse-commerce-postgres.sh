#!/usr/bin/env bash
# Test-only PostgreSQL 16 instance. Never connects to an existing application database.
set -euo pipefail
cd "$(dirname "$0")/../api"

tmp="$(mktemp -d)"
pg="$tmp/package/native/bin"
started=0
cleanup() {
  if [[ "$started" == 1 ]]; then "$pg/pg_ctl" -D "$tmp/data" -m fast -w stop || true; fi
  rm -rf -- "$tmp"
}
trap cleanup EXIT

# Docker Hub authentication has blocked the CI service job. Use a pinned
# PostgreSQL distribution for this disposable x64 Linux rehearsal only.
npm pack @embedded-postgres/linux-x64@16.16.0-beta.19 --ignore-scripts --silent --pack-destination "$tmp"
archive="$tmp/embedded-postgres-linux-x64-16.16.0-beta.19.tgz"
echo "f7dc45c1197efdda245140438d40b8d82294ad653ea3d88995b93853bfd2d112777cddc8da0dc399c8f548180a965ae0bc55cf45ba2a301f92b00a66ebf5bd11  $archive" | sha512sum -c -
tar -xzf "$archive" -C "$tmp"
(cd "$tmp/package" && node scripts/hydrate-symlinks.js)
export LD_LIBRARY_PATH="$tmp/package/native/lib"
"$pg/postgres" --version | grep -Fx 'postgres (PostgreSQL) 16.16'

export DATABASE_HOST=127.0.0.1
export DATABASE_PORT=55439
export DATABASE_NAME=kora_test
export DATABASE_USER=kora_rehearsal
export DATABASE_PASSWORD="$(node -e 'process.stdout.write(require("crypto").randomBytes(24).toString("hex"))')"
export COMMERCE_PRICING_INTEGRATION_TEST=1
printf '%s\n' "$DATABASE_PASSWORD" > "$tmp/password"
chmod 600 "$tmp/password"
"$pg/initdb" -D "$tmp/data" -U "$DATABASE_USER" -A scram-sha-256 --pwfile="$tmp/password" --no-locale --encoding=UTF8 >/dev/null
"$pg/pg_ctl" -D "$tmp/data" -l "$tmp/postgres.log" -o "-h 127.0.0.1 -p $DATABASE_PORT -c unix_socket_directories=''" -w start || { cat "$tmp/postgres.log"; exit 1; }
started=1
node <<'JS'
const { Client } = require('pg');
(async () => {
  const client = new Client({host:process.env.DATABASE_HOST,port:Number(process.env.DATABASE_PORT),user:process.env.DATABASE_USER,password:process.env.DATABASE_PASSWORD,database:'postgres'});
  await client.connect();
  try {
    const {rows:[target]} = await client.query("SELECT current_database() AS database, current_user AS username, current_setting('server_version_num') AS version");
    if (target.database !== 'postgres' || target.username !== process.env.DATABASE_USER || target.version !== '160016') throw Error('Unexpected rehearsal database');
    await client.query('CREATE DATABASE kora_test');
  } finally { await client.end(); }
})().catch(err => { console.error(err); process.exitCode = 1; });
JS
# Execute complete ERP migration history in the new database, then check replay.
npm run migration:run
npm run migration:run
npm test -- --runInBand commerce-pricing.integration.spec.ts commerce-groups.integration.spec.ts commerce-listings.integration.spec.ts
# Exercise the real application startup and HTTP contract tests against the local fixture DB.
export JWT_SECRET="$(node -e 'process.stdout.write(require("crypto").randomBytes(32).toString("hex"))')"
npm run test:e2e -- --runInBand

# Cold backup & restore of synthetic fixture DB only. Never reads the VPS or Drive backup.
# The same cluster is stopped before copying so WAL and data files have a consistent state.
fingerprint() {
  node <<'JS'
const {Client}=require('pg');
(async()=>{
 const client=new Client({host:process.env.DATABASE_HOST,port:Number(process.env.DATABASE_PORT),database:'kora_test',user:process.env.DATABASE_USER,password:process.env.DATABASE_PASSWORD});
 await client.connect();
 try {
  const {rows:[r]}=await client.query(`SELECT
   (SELECT count(*) FROM migrations) AS migrations,
   (SELECT count(*) FROM commerce_orders) AS orders,
   (SELECT coalesce(sum(total_minor),0) FROM commerce_orders) AS order_total,
   (SELECT coalesce(sum(discount_minor),0) FROM commerce_orders) AS discounts,
   (SELECT count(*) FROM commerce_bundle_redemptions) AS bundles,
   (SELECT count(*) FROM commerce_stock_reservation_lines) AS reservation_lines,
   (SELECT count(*) FROM commerce_customers) AS customers,
   (SELECT count(*) FROM catalog_media_files) AS media,
   (SELECT md5(coalesce(string_agg(md5(data),',' ORDER BY media_id),'')) FROM catalog_media_files) AS media_checksum`);
  if(Number(r.orders)<1||Number(r.media)<1||Number(r.bundles)<1)throw Error('Missing fixture records');
  process.stdout.write(JSON.stringify(r));
 } finally {await client.end();}
})().catch(err=>{console.error(err.message);process.exitCode=1;});
JS
}
before="$(fingerprint)"
"$pg/pg_ctl" -D "$tmp/data" -m fast -w stop
started=0
tar -czf "$tmp/rehearsal-backup.tar.gz" -C "$tmp" data
mkdir "$tmp/restore"
tar -xzf "$tmp/rehearsal-backup.tar.gz" -C "$tmp/restore"
# Original cluster stays stopped; move the restored copy to the existing test-only path.
mv "$tmp/data" "$tmp/original-data"
mv "$tmp/restore/data" "$tmp/data"
"$pg/pg_ctl" -D "$tmp/data" -l "$tmp/restore.log" -o "-h 127.0.0.1 -p $DATABASE_PORT -c unix_socket_directories=''" -w start
started=1
after="$(fingerprint)"
test "$before" = "$after"
echo 'Disposable PostgreSQL backup/restore verified: migrations, order totals, discounts, reservation lines, accounts, bundles and catalog media checksum match.'
