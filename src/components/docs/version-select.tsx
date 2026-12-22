import { cn } from '../../lib/utils';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../select';
import { useDocsRouter } from './docs-router';

/** A version of the docs, for the version select. */
export type DocsVersion = {
    /** The version's id, such as `0.x`. */
    id: string;
    /** What the select shows after "Version", such as `0.x`. */
    label: string;
    /** Whether this is the latest version, which the select marks. */
    latest: boolean;
    /** The same page in this version, or its first page; null when the version has no page to go to. */
    url: string | null;
};

export type VersionSelectProps = {
    /** The id of the version being read. */
    version: string;
    versions: DocsVersion[];
    className?: string;
};

/**
 * Picks the docs version. Each option already points at the same page in
 * that version, or its first page when the page is not there. Picking one
 * goes there through the host's router.
 */
export function VersionSelect({ version, versions, className }: VersionSelectProps) {
    const { navigate } = useDocsRouter();

    return (
        <Select
            value={version}
            onValueChange={(id) => {
                const target = versions.find((v) => v.id === id);

                if (target?.url) {
                    navigate(target.url);
                }
            }}
        >
            <SelectTrigger
                aria-label="Docs version"
                className={cn(
                    'h-9 w-full rounded-[2px] bg-white text-sm text-docs-ink shadow-none',
                    className,
                )}
            >
                <SelectValue />
            </SelectTrigger>
            <SelectContent>
                {versions.map((v) => (
                    <SelectItem key={v.id} value={v.id}>
                        <span>Version {v.label}</span>
                        {v.latest && <span className="text-xs text-docs-body">latest</span>}
                    </SelectItem>
                ))}
            </SelectContent>
        </Select>
    );
}
