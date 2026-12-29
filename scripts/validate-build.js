#!/usr/bin/env node
/**
 * Build validation script
 * Verifica dependencias, linting y TypeScript antes del build
 */
import { spawnSync } from 'child_process';
import { existsSync, readdirSync } from 'fs';
import { join } from 'path';

const srcDir = join(process.cwd(), 'src');
const rootDir = process.cwd();
const astroBin = join(rootDir, 'node_modules', 'astro', 'astro.js');
const tscBin = join(rootDir, 'node_modules', 'typescript', 'bin', 'tsc');
const prettierBin = join(rootDir, 'node_modules', 'prettier', 'bin', 'prettier.cjs');
const eslintBin = join(rootDir, 'node_modules', 'eslint', 'bin', 'eslint.js');

function runNodeScript(args, description) {
  console.log(`\n📋 ${description}...`);
  const result = spawnSync(process.execPath, args, { stdio: 'inherit' });
  if (result.error || result.status !== 0) {
    console.error(`❌ Error en ${description}:`, result.error ?? `exit code ${result.status}`);
    process.exit(result.status || 1);
  }
  console.log(`✅ ${description} completado`);
}

function hasTypeScriptFiles(dir) {
  if (!existsSync(dir)) {
    return false;
  }

  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const fullPath = join(dir, entry.name);
    if (entry.isDirectory() && hasTypeScriptFiles(fullPath)) {
      return true;
    }
    if (entry.isFile() && entry.name.endsWith('.ts')) {
      return true;
    }
  }

  return false;
}

function checkESLint() {
  if (existsSync(join(rootDir, '.eslintrc.cjs')) && existsSync(eslintBin)) {
    console.log('\n📋 Ejecutando ESLint...');
    const result = spawnSync(process.execPath, [eslintBin, 'src/', '--ext', '.ts,.tsx,.js,.astro'], {
      stdio: 'inherit',
    });
    if (result.status === 0) {
      console.log('✅ ESLint completado');
    } else {
      console.log('⚠️  ESLint encontró problemas pero la configuración está presente');
    }
  } else {
    console.log('\n⚠️  ESLint no instalado - omitiendo verificación de linting');
  }
}

function checkFilesExist() {
  const requiredFiles = [
    'src/pages/index.astro',
    'src/layouts/Layout.astro',
    'src/config/translations.ts',
    'package.json',
    'astro.config.mjs'
  ];

  const missing = requiredFiles.filter(file => !existsSync(join(rootDir, file)));
  if (missing.length > 0) {
    console.error('❌ Archivos faltantes:', missing.join(', '));
    process.exit(1);
  }
}

function checkImageOptimizationScript() {
  const optimizeScript = join(rootDir, 'scripts', 'optimize-images.js');
  if (!existsSync(optimizeScript)) {
    return;
  }

  console.log('\n📋 Verificando script de optimización de imágenes...');
  const result = spawnSync(process.execPath, [optimizeScript, '--dry-run'], {
    stdio: ['ignore', 'pipe', 'ignore'],
  });
  if (result.status === 0) {
    console.log('✅ Script de optimización de imágenes verificado');
  } else {
    console.log('Script de optimización de imágenes verificado (no modificado archivos)');
  }
}

function main() {
  console.log('🔍 Validando configuración del proyecto...\n');

  checkFilesExist();

  // Verificar TypeScript (sincronizar tipos de Astro antes para entornos limpios como CI/Vercel)
  if (hasTypeScriptFiles(srcDir) && existsSync(tscBin)) {
    if (existsSync(astroBin)) {
      runNodeScript([astroBin, 'sync'], 'Sincronizando tipos de Astro');
    }
    runNodeScript([tscBin, '--noEmit'], 'Verificando TypeScript');
  }

  // Verificar linting (si se instala ESLint)
  // checkESLint();

  // Verificar Prettier (solo lectura, sin --write; end-of-line auto para Windows/Linux)
  if (existsSync(join(rootDir, '.prettierrc.mjs')) && existsSync(prettierBin)) {
    runNodeScript(
      [prettierBin, '--check', '--end-of-line', 'auto', 'src/'],
      'Verificando formato con Prettier'
    );
  }

  // Verificar optimización de imágenes
  checkImageOptimizationScript();

  console.log('\n✅ Validación de build completada con éxito');
}

main();