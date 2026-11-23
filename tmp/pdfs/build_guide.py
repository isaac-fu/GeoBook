from pathlib import Path
from reportlab.pdfgen import canvas
from reportlab.lib import colors
from reportlab.lib.styles import ParagraphStyle
from reportlab.platypus import Paragraph
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from pypdf import PdfReader
import re

ROOT=Path(__file__).resolve().parents[2]
OUT=ROOT/'output/pdf/cs149_midterm_cheat_sheet.pdf'
pdfmetrics.registerFont(TTFont('Arial','C:/Windows/Fonts/arial.ttf'))
pdfmetrics.registerFont(TTFont('Arial-Bold','C:/Windows/Fonts/arialbd.ttf'))
pdfmetrics.registerFont(TTFont('MathSymbols','C:/Windows/Fonts/seguisym.ttf'))
pdfmetrics.registerFontFamily('Arial',normal='Arial',bold='Arial-Bold',italic='Arial',boldItalic='Arial-Bold')
# Six explicitly balanced columns; notation is defined beside each formula.
cols=[
[
('H','08  DEADLOCKS'),
('P','<b>Deadlock:</b> each process in a set waits for an event/resource only another member can cause/release. Resource use: request, use, release. <b>All four necessary conditions:</b> mutual exclusion; hold and wait; no preemption; circular wait. Starvation = indefinite postponement; can occur without deadlock.'),
('P','<b>Resource-allocation graph (RAG):</b> process P = circle; resource type R = box; dots = instances. P → R requests; R → P assigns. No cycle ⇒ no deadlock. Cycle ⇒ deadlock if each type has one instance; with multiple instances, cycle is necessary but insufficient.'),
('S','Prevention vs. avoidance vs. detection'),
('P','<b>Prevention:</b> break a necessary condition. Share resources if possible; request everything initially or only while holding nothing (poor utilization/starvation); preempt held resources if a new request cannot be granted (requires restorable state); impose a total resource order and acquire in increasing order. For account transfers, order by account ID, not by source/destination.'),
('P','<b>Avoidance:</b> know future maximum claims; grant only if state stays <b>safe</b>. Safe = some ordering lets every process finish using available resources plus those released by predecessors. Unsafe does <b>not</b> imply already deadlocked. Single instance/type: declare dashed claim edges P → R; grant only if assignment creates no cycle, including claims. Release converts assignment back to claim.'),
('S',"Banker's algorithm (multiple instances/type)"),
('P','n processes, m resource types. <b>A</b> = Available vector; <b>Alloc</b>, <b>Max</b>, <b>Need</b> = n × m matrices. <b>Need = Max − Alloc</b>. Vector comparisons are componentwise; total resources = A + column sums of Alloc.'),
('P','<b>Safety test:</b> Work = A; Finish[i] = false. Repeatedly choose unfinished i with Need[i] ≤ Work; set Work += Alloc[i], Finish[i] = true; record i. All finish ⇒ safe sequence. Stuck with unfinished processes ⇒ unsafe. Add <b>Alloc</b>, not Max or Need; Work simulates completion, not a real allocation.'),
('P','<b>New request r from i:</b> (1) r ≤ Need[i], else exceeds claim. (2) r ≤ A, else wait. (3) Tentatively A −= r; Alloc[i] += r; Need[i] −= r. (4) Safety test: safe ⇒ grant; unsafe ⇒ restore all three and wait. Safety/detection cost O(mn²).'),
('S','Detection and recovery'),
('P','<b>One instance/type:</b> wait-for graph Pᵢ → Pⱼ means i waits for j; cycle ⇔ deadlock. <b>Multiple instances:</b> use current <b>Request</b> instead of Need. Work = A; Finish[i] = true if Alloc[i] is zero, false otherwise. Repeatedly finish i when Request[i] ≤ Work, then Work += Alloc[i]. Remaining false entries identify deadlocked resource holders.'),
('P','<b>Recovery:</b> abort all, or one at a time and retest; or preempt resources and roll back to a checkpoint. Choose victim by priority, progress, held/needed resources, and recovery cost. Include past rollbacks to avoid repeatedly starving one victim. More frequent detection costs CPU but can reduce recovery work.'),
('S','Quick trace check'),
('P','A = (1,0); Alloc₀ = (1,0), Need₀ = (0,1); Alloc₁ = (0,1), Need₁ = (1,0). Finish P₁ first: Work = (1,1); then P₀: Work = (2,1). Sequence ⟨P₁,P₀⟩ proves safety; another valid sequence is equally acceptable.'),
],
[
('H','09  MAIN MEMORY'),
('P','<b>Logical/virtual address:</b> CPU-generated; <b>physical:</b> memory location. MMU translates at run time. Relocation: physical = base + logical, provided 0 ≤ logical &lt; limit; otherwise trap. Only privileged code changes protection registers.'),
('P','<b>Binding:</b> compile time → absolute code, recompile to move; load time → relocatable code, loader selects base; execution time → hardware mapping permits movement while running. <b>Dynamic loading:</b> load routine on first call. <b>Dynamic linking:</b> resolve library via stub at run time; shared libraries save space; version compatibility matters.'),
('P','<b>Swapping:</b> move process to/from backing store; time dominated by bytes/rate in each direction (100 MB at 50 MB/s = 2 s each way). Run-time relocation permits a different return address. Pending I/O requires pinning or kernel buffers. Slides’ mobile model reclaims clean file pages/terminates apps rather than conventional swap.'),
('S','Contiguous allocation and segmentation'),
('P','<b>First fit:</b> first large-enough hole. <b>Best fit:</b> smallest adequate hole. <b>Worst fit:</b> largest hole. Split allocated hole; coalesce adjacent holes on free. <b>External fragmentation:</b> enough total space, no adequate contiguous region. <b>Internal:</b> unused space inside allocation. Compaction fixes external fragmentation but needs dynamic relocation; first-fit 50% rule: about 0.5N holes for N allocations, roughly 1/3 space unusable under its assumptions.'),
('P','<b>Segmentation:</b> variable-size logical units (code, stack, arrays); address (s,d). Require s &lt; STLR and 0 ≤ d &lt; limit[s]; physical = base[s] + d. STBR points to segment table. Supports per-segment protection/sharing; suffers external fragmentation.'),
('S','Paging: calculations and protection'),
('P','Pages = virtual blocks; frames = same-sized physical blocks. Noncontiguous placement eliminates external fragmentation; last page may waste space. For page size <b>P = 2ᵇ</b> bytes and v-bit virtual address: <b>VPN = ⌊VA/P⌋; offset = VA mod P; PA = frame[VPN] × P + offset.</b> Offset has b bits, VPN has v − b bits. Frame bits = physical-address bits − b.'),
('P','<b>Frames needed = ⌈size/P⌉; waste = ⌈size/P⌉P − size</b> (0 if exact multiple), average ≈ P/2, worst P − 1 byte. Example: 72,766 B / 2,048 B → 36 frames, 962 B waste. Larger pages reduce table overhead but increase internal waste.'),
('P','<b>Flat page table:</b> 2^(v−b) entries × entry bytes. 32-bit VA, 4 KiB pages, 4-B PTE → 2²⁰ entries = 4 MiB per process. PTBR = table base; PTLR = table length. R/W/X bits protect pages; invalid or disallowed access traps. Reentrant read-only code can map to the same frames in many processes; data stays private unless explicitly shared.'),
('S','TLB and page-table structures'),
('P','<b>TLB:</b> associative cache of translations. Hit → frame immediately; miss → page-table walk and refill. <b>TLB miss ≠ page fault.</b> ASID tags separate processes; otherwise flush on context switch. With hit ratio h, lookup t, memory access M, one-level table and no faults: <b>EAT = h(t+M)+(1−h)(t+2M) = t+(2−h)M.</b> For k table levels, miss costs t+(k+1)M. Assumes serial lookup/no walk cache.'),
('P','<b>Timing caveat:</b> slide 9.44’s 120 ns/101 ns examples omit t. With t = 20 ns and M = 100 ns, h = .8 gives 140 ns; h = .99 gives 121 ns. Use the problem’s stated assumptions. <b>TLB reach = entries × page size;</b> inadequate reach increases TLB misses, not necessarily page faults.'),
('P','<b>Hierarchical:</b> split VPN into indices; allocate lower tables only where used. <b>Hashed:</b> VPN hashes to chain of (VPN, frame, next); clustered entries map several pages, good for sparse spaces. <b>Inverted:</b> one entry per physical frame with PID/VPN; saves table space, needs search/hash, complicates sharing.'),
('P','<b>Architecture examples (slides):</b> IA-32: segmentation → linear address → paging; 4 KiB/4 MiB pages, private LDT/shared GDT. PAE: 3 levels, 64-bit PTEs, 36-bit physical addresses. x86-64 example: 48-bit VA, four 9-bit indices + 12-bit offset for 4 KiB pages; also 2 MiB/1 GiB pages. ARM example: sections use one level, smaller pages two; micro/main TLBs. SPARC: TLB → TSB → kernel hash lookup.'),
],
[
('H','10  VIRTUAL MEMORY'),
('P','Virtual space can exceed RAM; only active pages reside in memory. Sparse heap/stack regions need no frames until used. <b>Demand paging:</b> fetch only on reference; pure demand starts with no pages. Hardware needs present/valid bits, backing storage, restartable instructions. In ch. 9 invalid means illegal; ch. 10 uses invalid for nonresident too: OS must distinguish.'),
('P','<b>Page fault:</b> trap → validate address (illegal ⇒ abort) → locate backing page → find free frame or choose victim → write victim if dirty → read desired page → update page/frame tables and TLB → restart faulting instruction. Process blocks during I/O; another can run. Dirty bit avoids unnecessary writes; clean file-backed pages can be discarded/reloaded; anonymous dirty pages need backing storage.'),
('P','<b>EAT = (1−p)M + pF</b>, where p = fault probability and F = total fault-path time (trap, queue, transfers, restart). If dirty probability d, include d × writeback cost in F. Keep units consistent: 1 ms = 10⁶ ns. M = 200 ns, F = 8 ms ⇒ EAT = 200 + 7,999,800p ns. For &lt;10% slowdown: p &lt; 2.5×10⁻⁶ (~1/400,000).'),
('S','Page replacement: simulate every reference'),
('P','<b>FIFO:</b> evict oldest loaded; hits do not change order. May show <b>Belady’s anomaly</b>: more frames → more faults. <b>OPT:</b> evict page whose next use is farthest away (never again wins); minimum faults, future knowledge required. <b>LRU:</b> evict least recently referenced; update recency even on hits. Timestamp counter or recency stack; costly. LRU/OPT have stack property, so no Belady anomaly.'),
('P','<b>Clock/second chance:</b> circular FIFO + reference bit R; each access sets R = 1. At hand: R = 1 ⇒ clear and advance; R = 0 ⇒ replace and advance. Track initial hand/bits and insertion convention. <b>Enhanced clock:</b> prefer lowest (R,dirty) class: (0,0), (0,1), (1,0), (1,1). <b>LFU:</b> smallest use count; <b>MFU:</b> largest (small count may mean just loaded).'),
('P','<b>Trace rule:</b> start with stated frames, count every absent reference including initial loads, and update algorithm state on hits as required. Slides’ 3-frame string 7,0,1,2,0,3,0,4,2,3,0,3,0,3,2,1,2,0,1,7,0,1: <b>FIFO 15, OPT 9, LRU 12 faults.</b> Belady example 1,2,3,4,1,2,5,1,2,3,4,5: FIFO 3 frames = 9; 4 frames = 10.'),
('S','Frame allocation, locality, thrashing'),
('P','<b>Equal:</b> m/n frames per process. <b>Proportional:</b> aᵢ = m·sᵢ/Σsⱼ (round while preserving total). Priority-based allocation favors higher priorities; minimum frames depend on instruction architecture. <b>Global</b> replacement may take another process’s frames (higher throughput, variable performance); <b>local</b> uses own allocation (isolation, possible underuse). NUMA: allocate memory near executing CPU, preserve affinity.'),
('P','<b>Thrashing:</b> too few frames for active localities → repeated faults, low CPU use; adding more processes can worsen it. <b>Working set WSSᵢ(Δ)</b> = number of distinct pages in last Δ references; demand <b>D = ΣWSSᵢ</b>. If D &gt; available frames m, suspend/swap out processes. Δ too small misses locality; too large combines localities. Approximate with sampled reference bits. <b>PFF:</b> above upper bound give frames; below lower reclaim; if no frames, reduce load.'),
('S','Sharing, kernel allocation, other issues'),
('P','<b>COW:</b> fork initially shares pages; write traps and copies just that page. Zero-fill newly allocated pages to prevent data leakage. <b>mmap:</b> file blocks mapped into virtual space; accesses fault pages in, later act as memory operations; shared maps support IPC, private writable maps can use COW. Dirty writes reach storage via writeback/synchronization, not necessarily at each store.'),
('P','<b>Buddy:</b> round request up to power of 2, recursively split; merge only matching free buddies. Fast coalescing; internal waste (21 KiB → 32 KiB). <b>Slab:</b> per-object-type caches of initialized objects in slabs; allocate partial → empty → new slab; fast reuse, less allocation waste. SLAB/SLOB/SLUB are Linux variants in slides.'),
('P','<b>Free-page buffering:</b> keep pool; prewrite dirty victims, retain old contents until reuse. <b>Prepaging:</b> prefetch likely pages; wasted if unused. <b>Locality:</b> traverse row-major array by rows; column traversal may fault per element with too few frames. Pin I/O pages against eviction. Windows example: clustered demand paging + working-set min/max and trimming. Solaris: pageout modified clock; lotsfree/desfree/minfree trigger increasing reclaim.'),
],
[
('H','11  MASS STORAGE'),
('P','<b>HDD:</b> platters, tracks, sectors; tracks at one arm position form cylinder. Seek moves arm; rotation waits for sector. Controller maps logical blocks and remaps bad sectors. <b>SSD:</b> nonvolatile, no seek/rotation. <b>Tape:</b> sequential backup/archive; slow random access.'),
('P','<b>Rotation period = 60/RPM s; average rotational latency = 30/RPM s.</b> Average access latency = seek + rotational latency. <b>I/O time = queue + seek + rotation + bytes/rate + controller overhead.</b> Omit queue if excluded by question. Distinguish bit/s from byte/s (8 bits/B). 7200 RPM → 4.17 ms average rotation. Disk bandwidth = total bytes / total elapsed service interval.'),
('S','Disk scheduling: order, then sum distances'),
('P','<b>Head movement = Σ|next − current|.</b> Include initial head; know direction and cylinder endpoints. <b>FCFS:</b> arrival order, fair/simple, large seeks. <b>SSTF:</b> nearest pending request each step, can starve far requests. <b>SCAN:</b> sweep to physical end, reverse, service both directions. <b>LOOK:</b> reverse at last pending request. <b>C-SCAN:</b> service one direction only, go to end, wrap to opposite end without servicing return; more uniform wait. <b>C-LOOK:</b> wrap last request → first request; never go to physical end. Count wrap movement unless told otherwise; stop when final request is served.'),
('P','<b>Worked queue:</b> start 53; requests 98,183,37,122,14,124,65,67; range 0–199. FCFS = 640. SSTF order 65,67,37,14,98,122,124,183 ⇒ 236. Initially downward: SCAN via 0 ⇒ 236; LOOK via 14 ⇒ 208. Initially upward: C-SCAN via 199,0 ⇒ 382; C-LOOK via 183,14 ⇒ 322. Values change with initial direction/wrap convention.'),
('S','Attachment and disk management'),
('P','<b>Host-attached:</b> local controller/bus. <b>NAS:</b> remote files via NFS/CIFS and RPC. <b>SAN:</b> shared block storage over fabric; LUN identifies logical unit; masking controls host visibility. <b>iSCSI:</b> SCSI block commands over IP. Arrays add caches, RAID, hot spares, snapshots, replication.'),
('P','<b>Low-level format:</b> sectors, headers, ECC. <b>Partition:</b> divide device into logical disks. <b>Logical format:</b> build file-system metadata. <b>Boot block:</b> loader read by initial firmware bootstrap. <b>Bad blocks:</b> remap via sector sparing. <b>Swap:</b> file or raw partition; tracks page slots; clean executable pages reload from file, dirty anonymous pages need swap/backing.'),
('S','RAID: N equal disks of capacity C'),
('P','<b>0:</b> striping, capacity NC, no redundancy. <b>1:</b> mirroring, typically NC/2, survives one failure per mirror pair. <b>2:</b> ECC striping. <b>3:</b> fine-grain/bit-interleaved dedicated parity. <b>4:</b> block stripes + dedicated parity disk (write bottleneck). <b>5:</b> distributed single parity, (N−1)C, survives any 1 disk failure. <b>6:</b> dual parity, (N−2)C, survives any 2. Parity reconstructs missing data (XOR for single parity); updates add write overhead.'),
('P','<b>1+0:</b> stripe across mirror pairs; can survive multiple failures if no pair loses both copies. <b>0+1:</b> mirror stripe sets; one failure disables that stripe side, so another on the surviving side can destroy data. <b>Hot spare:</b> automatic rebuild target, shortens exposure. For independent mirrored failures: <b>MTTDL ≈ MTTF²/(2·MTTR)</b>; correlated failures weaken model.'),
('P','<b>RAID protects against disk failures;</b> backups/replication address other losses. Snapshot = point-in-time view; replication = duplicate writes elsewhere (sync/async). ZFS checksums data/metadata through parent pointers; redundant copies permit repair; pools share space among file systems.'),
('P','<b>Stable-storage approximation:</b> independent nonvolatile copies + controlled updates. Write copy 1 successfully, then copy 2; acknowledge only after both. Crash may leave old/new/partial blocks; recovery checks copies and restores consistency. NVRAM can accelerate writes.'),
],
[
('H','12  I/O SYSTEMS'),
('P','<b>Port:</b> connection; <b>bus:</b> shared interconnect; <b>controller:</b> device electronics; <b>driver:</b> device-specific OS code behind uniform interface. Registers: data-in/out, status, control. <b>Port I/O</b> uses special instructions; <b>memory-mapped I/O</b> maps device registers into address space (different from mapping a file). Protect registers/privileged operations.'),
('P','<b>Polling:</b> repeatedly test busy/status bit; low overhead for short waits, wastes CPU for long waits. <b>Interrupts:</b> device signals CPU → vector dispatches handler → save/restore state; maskable priorities defer some interrupts. Traps/exceptions also enter kernel (syscall/page fault). <b>DMA:</b> CPU sets source, destination, mode, byte count; controller transfers device↔RAM, may steal bus cycles, interrupts on completion. CPU still sets up/completes operation; pin involved pages.'),
('P','<b>Interfaces:</b> block devices read/write/seek; character devices get/put streams; networks use sockets; ioctl handles device-specific controls. Timers provide time/periodic interrupts. <b>Blocking:</b> caller sleeps until done. <b>Nonblocking:</b> returns promptly with available data/count or would-block. <b>Asynchronous:</b> submit, continue, receive later completion. select tests readiness. Vectored/scatter-gather I/O handles several buffers per call, reducing overhead.'),
('P','<b>Buffer:</b> holds data in transit; absorbs speed/size mismatches, preserves copy semantics. <b>Cache:</b> faster retained copy for reuse. <b>Spool:</b> queue complete jobs for single-user device (printer). Kernel also schedules requests, reserves devices, tracks state, retries/logs errors, protects access. Reservation can deadlock.'),
('P','<b>I/O path:</b> syscall → resolve file/device → cache or driver queue → transfer → interrupt → wake caller/return. <b>STREAMS:</b> full-duplex head↔modules↔driver; read/write queues, messages, flow control. <b>Performance:</b> fewer copies/context switches/interrupts; larger transfers, DMA, smart controllers; balance bus/CPU/memory/device. Power: shut idle branches; wake locks inhibit sleep.'),
('H','13  FILE-SYSTEM INTERFACE'),
('P','<b>File:</b> named logical byte/record sequence. Metadata: identifier, type, location, size, permissions, owner/group, timestamps. Operations: create, open, read, write, seek, close, delete, truncate. <b>Truncate</b> empties contents while retaining file attributes; delete removes a name/file. Extensions indicate type by convention.'),
('P','<b>Open:</b> lookup pathname, check rights, establish in-memory open entry and return descriptor/handle. Track current offset, access mode, disk location, open count; close releases open state. <b>Shared lock</b> permits readers; <b>exclusive</b> excludes others. <b>Mandatory</b> enforced by OS; <b>advisory</b> requires cooperation.'),
('P','<b>Sequential access:</b> next read/write and reset; <b>direct:</b> read/write relative record/block n; supports random access and can simulate sequential. <b>Indexed:</b> key/index locates record, possibly multilevel index (ISAM). Structure may be bytes, records, or complex application format.'),
('P','<b>Directories:</b> single-level: name collisions/no grouping; two-level: per-user names, little grouping; tree: hierarchy, absolute path from root / relative from current directory; acyclic graph: shared files/subdirs, aliases; general graph: cycles complicate traversal/deletion. Reference counts/backpointers track links; cycles need tracing GC or prevention. <b>Mount:</b> attach a file system at a directory mount point; volume contains a file system; raw partition has none.'),
('P','<b>Sharing:</b> UID/GID establish owner/group rights. Remote client/server access via NFS/CIFS; ordinary file calls become RPCs. Network/server failures add recovery complexity; stateless NFSv3 requests include needed context. Directory/naming services: LDAP, DNS, NIS, Active Directory. <b>UNIX consistency:</b> writes visible immediately to others accessing same open file; shared offsets possible. <b>AFS session semantics:</b> updates become visible to later sessions after close.'),
('P','<b>Protection:</b> read/write/execute/append/delete/list via ACLs or groups. UNIX mode digits for <b>owner, group, other</b>: r = 4, w = 2, x = 1; add granted bits. <b>chmod 761</b> = rwx rw- --x; <b>640</b> = rw- r-- ---. chgrp changes group. Directory r lists names, w changes entries, x permits traversal; deletion is governed mainly by parent-directory permissions.'),
],
[
('H','14  FILE-SYSTEM IMPLEMENTATION'),
('P','<b>Layers (top→bottom):</b> logical FS (names, metadata, FCB/inode, protection) → file-organization module (logical→physical blocks, allocation/free space) → basic FS (block I/O, buffers/cache) → I/O control (drivers/interrupts) → devices. Layering reduces complexity but adds overhead.'),
('P','<b>On disk:</b> boot control block; volume control block/superblock (block size/count, free-space state); directories (name→file identifier); FCB/inode (file attributes and block addresses). <b>In memory:</b> mount table, cached inodes, system/per-process open-file tables, buffers. Descriptor → open entry → inode → data blocks. <b>Directory lookup:</b> linear list O(n), simple; hash average fast, collisions need handling; trees support ordered lookup.'),
('S','Allocation: know mapping and tradeoffs'),
('P','Let <b>B</b> = block bytes, <b>L</b> = byte offset; <b>q = ⌊L/B⌋, r = L mod B</b>. <b>Contiguous:</b> store start + length; physical block = start + q, displacement r. Fast sequential/random I/O; growth difficult, external fragmentation. <b>Extents:</b> list of contiguous runs; find extent containing q then offset within run; easier growth, locality retained.'),
('P','<b>Linked:</b> scattered blocks hold next pointers; easy growth, no external fragmentation, pointer overhead/loss risk, random access traverses chain. With p pointer bytes in each B-byte block, payload B−p: divide L by B−p; data displacement r+p if pointer stored first. <b>FAT:</b> next-block links centralized in table indexed by block number; cacheable, but still follow chain.'),
('P','<b>Indexed:</b> per-file block(s) of data-block pointers; logical block q selects index[q]; random access and growth without external fragmentation, index overhead for small files. Large files use linked index blocks, multilevel indexing, or combined inode with direct + single/double/triple indirect pointers.'),
('P','<b>Index arithmetic:</b> p-byte pointers, B-byte block ⇒ <b>K = B/p</b> pointers/index block. Single indirect covers KB data bytes; double K²B; triple K³B. With d direct pointers and one of each indirect: <b>max data = (d+K+K²+K³)B</b>, subject to address/file-offset limits. Metadata blocks are extra. B = 4096, p = 4 ⇒ K = 1024; double alone covers 4 GiB.'),
('P','<b>Locate inode block q (zero-based):</b> q &lt; d ⇒ direct[q]. Else subtract d; if q &lt; K ⇒ single[q]. Else subtract K; if q &lt; K² ⇒ double[⌊q/K⌋][q mod K]. Else subtract K²; triple indices = ⌊q/K²⌋, ⌊q/K⌋ mod K, q mod K. Then apply byte displacement r. <b>Cold reads with inode resident:</b> direct 1 I/O; single 2; double 3; triple 4 (including data). Cached index blocks reduce count.'),
('S','Free-space tracking'),
('P','<b>Bitmap:</b> one bit/block (slides: 1 free, 0 occupied); space <b>⌈number of blocks/8⌉ bytes</b>; easy contiguous-run search. Example: 2⁴⁰-B volume / 2¹²-B blocks = 2²⁸ bits = 32 MiB; four-block clusters reduce map to 8 MiB, increase allocation granularity. Free bit at word w, bit b ⇒ block = w × bits/word + b (zero-based).'),
('P','<b>Free list:</b> link free blocks, cheap individual allocation, hard contiguous-run discovery. <b>Grouping:</b> free block contains addresses of many free blocks plus link to next group. <b>Counting:</b> (start, run length), compact for adjacent free blocks. <b>ZFS space maps:</b> divide pool into metaslabs, log allocate/free runs; replay into in-memory balanced tree and merge adjacent free ranges.'),
('S','Performance and crash recovery'),
('P','Keep data/metadata near each other; use larger clusters to amortize I/O at cost of internal waste. <b>Read-ahead</b> prefetches sequential blocks; <b>free-behind</b> releases consumed blocks. <b>Unified buffer/page cache</b> shares cached file pages between read/write and mmap, avoiding double caching. Synchronous durable writes wait for storage; buffered asynchronous writes return earlier and require later writeback.'),
('P','<b>Consistency checking (fsck):</b> compare metadata, allocations, and data references; repair inconsistencies, potentially slow. <b>Journaling:</b> write transaction to durable log before applying metadata updates; commit log → apply home updates → checkpoint/reclaim log. After crash replay committed unapplied transactions; incomplete transactions need discard/undo according to design. Metadata journaling does not guarantee all user data survived. Backup/restore recovers lost content; journal chiefly restores structural consistency.'),
('P','<b>WAFL:</b> write-anywhere layout on NetApp filers, NVRAM write cache, NFS/CIFS services. Snapshot initially shares old blocks/root pointers; modification writes new blocks and updates active pointers while snapshot retains old versions. Snapshot space grows as blocks diverge; unchanged blocks stay shared.'),
],
]

# Continue chapters across columns to use the entire two-page area.
c8,c9,c10,c11,c12,c14=cols
cols=[
 c8+c9[:3],
 [('H','09  MAIN MEMORY / CONT.')]+c9[3:]+c10[:2],
 [('H','10  VIRTUAL MEMORY / CONT.')]+c10[2:],
 c11+c12[:2],
 [('H','12  I/O SYSTEMS / CONT.')]+c12[2:]+c14[:2],
 [('H','14  IMPLEMENTATION / CONT.')]+c14[2:]
]

W,H=612,792
margin=20
colgap=10
cw=(W-2*margin-2*colgap)/3
TOP=744
BOTTOM=30

def styles(fs):
 return {
 'H':ParagraphStyle('h',fontName='Arial-Bold',fontSize=10.1,leading=11.5,textColor=colors.HexColor('#123f50'),spaceAfter=5),
 'S':ParagraphStyle('s',fontName='Arial-Bold',fontSize=8.1,leading=9.3,textColor=colors.HexColor('#123f50'),spaceBefore=4,spaceAfter=2),
 'P':ParagraphStyle('p',fontName='Arial',fontSize=fs,leading=fs*1.10,spaceAfter=2,textColor=colors.HexColor('#111111'))}

def prepare(blocks,fs):
 st=styles(fs); ret=[]; total=0
 for typ,txt in blocks:
  txt=''.join(('<font name="MathSymbols">'+ch+'</font>') if ord(ch)>127 and ord(ch) not in pdfmetrics.getFont('Arial').face.charToGlyph else ch for ch in txt)
  p=Paragraph(txt,st[typ]); w,h=p.wrap(cw,1000)
  before=st[typ].spaceBefore; after=st[typ].spaceAfter
  ret.append((p,h,before,after,typ)); total+=before+h+after
 return ret,total

# All body text uses one consistent font size; decrease only if necessary.
fs=7.3
while max(prepare(b,fs)[1] for b in cols)>TOP-BOTTOM and fs>6.8:
 fs=round(fs-.05,2)
print('Body font',fs,'column width',round(cw,1),'heights',[round(prepare(b,fs)[1],1) for b in cols])
assert fs>=7.0, 'Density too high; edit content rather than making type smaller'
c=canvas.Canvas(str(OUT),pagesize=(W,H))
c.setTitle('CS149 Midterm Cheat Sheet | Chapters 8-14')
c.setAuthor('Study guide based on supplied Operating System Concepts chapter slides')
for page in range(2):
 c.setFillColor(colors.HexColor('#123f50')); c.rect(0,H-37,W,37,fill=1,stroke=0)
 c.setFillColor(colors.white); c.setFont('Arial-Bold',14); c.drawString(margin,H-22,'CS149  /  MIDTERM CHEAT SHEET')
 c.setFont('Arial',7.3); c.drawRightString(W-margin,H-21,('08–10   DEADLOCKS + MEMORY' if page==0 else '11–14   STORAGE + FILE SYSTEMS'))
 for col in range(3):
  x=margin+col*(cw+colgap); y=TOP
  if col:
   c.setStrokeColor(colors.HexColor('#c8d1d5')); c.setLineWidth(.4)
   c.line(x-colgap/2,BOTTOM,x-colgap/2,TOP)
  flow,total=prepare(cols[page*3+col],fs)
  for p,h,before,after,typ in flow:
   y-=before
   if typ=='H':
    c.setFillColor(colors.HexColor('#edf3f5')); c.rect(x-2,y-h-2,cw+4,h+4,fill=1,stroke=0)
   p.drawOn(c,x,y-h); y-=h+after
  assert y>=BOTTOM, (page,col,y)
 c.setStrokeColor(colors.HexColor('#123f50')); c.setLineWidth(.6); c.line(margin,24,W-margin,24)
 c.setFont('Arial',6); c.setFillColor(colors.HexColor('#4b5356'))
 c.drawString(margin,14,'Source: supplied ch08–ch14 slides, Operating System Concepts, 10th ed. (2018). KiB/MiB/GiB = binary units.')
 c.drawRightString(W-margin,14,f'{page+1} / 2')
 c.showPage()
c.save()
r=PdfReader(str(OUT)); assert len(r.pages)==2
print('Saved',OUT,'pages',len(r.pages),'words',sum(len(p.extract_text().split()) for p in r.pages))

