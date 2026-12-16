import { readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'

const manifestPath = resolve('android/app/src/main/AndroidManifest.xml')
const manifest = readFileSync(manifestPath, 'utf8')
const permissions = [
  'android.permission.READ_MEDIA_VIDEO',
  'android.permission.READ_MEDIA_AUDIO',
  'android.permission.READ_MEDIA_IMAGES',
  'android.permission.INTERNET',
]
const openingTag = manifest.match(/<manifest\b[^>]*>/)

if (!openingTag) {
  throw new Error(`Could not find the manifest root element in ${manifestPath}`)
}

let updated = manifest
let changed = false

const missingPermissions = permissions.filter(
  (permission) => !updated.includes(`android:name="${permission}"`),
)

if (missingPermissions.length > 0) {
  const declarations = missingPermissions
    .map((permission) => `    <uses-permission android:name="${permission}" />`)
    .join('\n')
  const insertionPoint = openingTag.index + openingTag[0].length
  updated =
    updated.slice(0, insertionPoint) + `\n${declarations}` + updated.slice(insertionPoint)
  changed = true
}

const applicationTag = updated.match(/<application\b[^>]*>/)
if (!applicationTag) {
  throw new Error(`Could not find the application element in ${manifestPath}`)
}

if (!/android:usesCleartextTraffic\s*=/.test(applicationTag[0])) {
  const replacedTag = applicationTag[0].replace(
    /<application\b/,
    '<application\n        android:usesCleartextTraffic="true"',
  )
  updated =
    updated.slice(0, applicationTag.index) +
    replacedTag +
    updated.slice(applicationTag.index + applicationTag[0].length)
  changed = true
} else if (/android:usesCleartextTraffic\s*=\s*"false"/.test(applicationTag[0])) {
  const replacedTag = applicationTag[0].replace(
    /android:usesCleartextTraffic\s*=\s*"false"/,
    'android:usesCleartextTraffic="true"',
  )
  updated =
    updated.slice(0, applicationTag.index) +
    replacedTag +
    updated.slice(applicationTag.index + applicationTag[0].length)
  changed = true
}

if (changed) {
  writeFileSync(manifestPath, updated)
}
