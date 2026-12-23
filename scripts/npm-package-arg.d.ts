// npm-package-arg ships no types. The release tests use it to read a publish argument as npm does.
declare module 'npm-package-arg' {
    interface Result {
        type: 'git' | 'tag' | 'version' | 'range' | 'file' | 'directory' | 'remote' | 'alias';
        raw: string;
        fetchSpec: string | null;
    }

    function npa(spec: string, where?: string): Result;

    export default npa;
}
