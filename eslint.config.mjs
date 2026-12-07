import { FlatCompat } from '@eslint/eslintrc'
import eslintJs from '@eslint/js'
import { dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const compat = new FlatCompat({
  baseDirectory: dirname(fileURLToPath(import.meta.url)),
  recommendedConfig: eslintJs.configs.recommended,
})

const eslintConfig = [
  ...compat.extends('next/core-web-vitals', 'next/typescript'),
  { ignores: ['.next/**', 'out/**', 'node_modules/**', 'next-env.d.ts'] },
]

export default eslintConfig
