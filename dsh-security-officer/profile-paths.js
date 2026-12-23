// DSH profile and dependency-directory resolution used by unified checks.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

function homeDir(env = process.env) {
    const value = env && env.DSH_HOME;
    if (typeof value === 'string' && value.length > 0) return value;
    return path.join(os.homedir(), '.dsh');
}

function profileCandidate(home, profile, source) {
    if (typeof profile !== 'string' || profile.trim() === '') return null;
    const dir = path.join(home, 'profiles', profile.trim());
    if (!fs.existsSync(path.join(dir, 'package.json'))) return null;
    return { dir, profile: profile.trim(), source };
}

export function resolveProfile(env = process.env, config = {}) {
    const home = homeDir(env);
    const envDir = env && env.DSH_PROFILE_DIR;
    if (typeof envDir === 'string' && envDir.length > 0) {
        const dir = path.resolve(envDir);
        if (fs.existsSync(path.join(dir, 'package.json'))) {
            return { home, dir, profile: path.basename(dir), source: 'env:DSH_PROFILE_DIR' };
        }
    }
    const fromEnv = profileCandidate(home, env && env.DSH_PROFILE, 'env:DSH_PROFILE');
    if (fromEnv) return { home, ...fromEnv };
    const fromConfig = profileCandidate(home, config.profile, 'config.profile');
    if (fromConfig) return { home, ...fromConfig };
    try {
        const profilesDir = path.join(home, 'profiles');
        const candidates = fs.readdirSync(profilesDir, { withFileTypes: true })
            .filter((entry) => entry.isDirectory() && fs.existsSync(path.join(profilesDir, entry.name, 'package.json')));
        if (candidates.length === 1) {
            return { home, dir: path.join(profilesDir, candidates[0].name), profile: candidates[0].name, source: 'auto-profile' };
        }
    } catch { /* no profiles directory */ }
    return null;
}

function resolveDependencyDir(home, profileDir, name) {
    const candidates = [
        path.join(profileDir, 'node_modules', name),
        path.join(home, 'profiles', 'node_modules', name),
    ];
    for (const dir of candidates) {
        if (fs.existsSync(path.join(dir, 'package.json'))) return dir;
    }
    return null;
}

export function resolvePackageDir(home, profileDir, name) {
    return resolveDependencyDir(home, profileDir, name);
}
