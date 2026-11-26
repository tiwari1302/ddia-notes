// Chapter 8: The Trouble with Distributed Systems
// Authoring guide: docs/AUTHORING.md
DDIA.registerChapter({
  id: "ch8",
  part: 2,
  number: 8,
  title: "The trouble with distributed systems",
  tagline: "Networks drop and delay messages, clocks drift and jump, processes freeze: how to stay correct when no node can be sure of anything.",
  overview: `<p>Earlier chapters treated faults as tidy events: a replica fails over, a transaction aborts. This chapter looks at what really happens once a system spans several machines. On a single computer, a hardware fault is deliberately turned into a total crash, so software can assume "works or dead".</p>
<p>Across a network you get <strong>partial failure</strong>: some parts work and others don't, and often nobody can tell which, or whether an operation succeeded (<a href="#/ch8/learn/partial-failure">partial failure</a>). The chapter is pessimistic on purpose. It lists what can go wrong so that Chapter 9 can build tools that stay correct anyway.</p>
<p>A node knows the world only through messages and its own clock, and both are unreliable. Say you send a request and hear nothing back. The request may have been lost, the server may have crashed or paused, or the reply may be lost or late. In most of those cases the work may well have been done (<a href="#/ch8/learn/unreliable-networks">a missing reply</a>). Timeouts are the only general failure detector. Packet networks and shared machines queue everything, so every timeout is a bet between false alarms and slow detection (<a href="#/ch8/learn/timeouts-and-delays">timeouts and delays</a>).</p>
<p>Clocks don't rescue you. The <strong>time-of-day clock</strong> can jump (<a href="#/ch8/learn/two-clocks">two clocks</a>), and last-write-wins on timestamps from skewed clocks silently throws away writes that were already acknowledged. Spanner avoids that by stating the clock's uncertainty openly and waiting it out (<a href="#/ch8/learn/ordering-by-timestamps">ordering by timestamps</a>).</p>
<p>No node can trust its own view. A process can freeze at any line and wake up still believing it holds a lease (<a href="#/ch8/learn/process-pauses">process pauses</a>).</p>
<p>Decisions need a <strong>majority quorum</strong>, meaning more than half of the voting nodes must agree (<a href="#/ch8/learn/truth-by-majority">truth by majority</a>). A node that was replaced but doesn't know it is called a zombie. The resource it writes to uses <strong>fencing tokens</strong> to reject stale writers (<a href="#/ch8/learn/fencing-tokens">fencing</a>).</p>
<p>All of that assumes nodes are mistaken but honest. Tolerating f nodes that lie takes n ≥ 3f + 1 nodes, and it is rarely worth the cost inside a datacenter (<a href="#/ch8/learn/byzantine-faults">Byzantine faults</a>).</p>
<p>Finally, the assumptions are written down as <strong>system models</strong>, usually partial synchrony with crash-recovery nodes. Correctness is split into <strong>safety</strong>, which must always hold, and <strong>liveness</strong>, which may wait for the network to behave (<a href="#/ch8/learn/system-models">system models</a>). Chapter 9's linearizability and consensus are built on exactly these assumptions.</p>`,

  // ------------------------------------------------------------------
  // CONCEPTS (teaching order, grouped by deep-dive section)
  // ------------------------------------------------------------------
  concepts: [
    // --- partial-failure ---
    {
      id: "partial-failure",
      term: "Partial failure",
      def: `In a <strong>partial failure</strong>, some parts of a distributed system fail while others keep working. The outcome is <strong>nondeterministic</strong>: the same request may succeed, fail, or leave you unable to tell what happened. A single computer, by contrast, is built to be either fully working or fully crashed.`,
      problem: `On one machine, hardware faults are turned into total crashes on purpose. You get a kernel panic rather than a wrong answer, so software can assume "works or dead". Across a network, some parts fail while others work, and you may not know whether an operation succeeded. Code written with single-machine assumptions then hangs, duplicates side effects or corrupts state.`,
      why: `This is the root difference between distributed and single-node programming. Supercomputers dodge it by turning any node failure into a total failure: stop the job and restart from the last checkpoint. An online service on thousands of commodity machines can't do that, because something is always broken and the service can't stop for a restart. So fault tolerance has to be built in software, out of unreliable parts, assuming from the start that anything that can go wrong will.<br><br>The <strong>fallacies of distributed computing</strong> are the habits this chapter breaks: "the network is reliable", "latency is zero", and so on. L Peter Deutsch and colleagues at Sun wrote them, and James Gosling added the eighth.`,
      ex: `In his LADIS 2009 keynote, Jeff Dean gave typical first-year numbers for a new Google cluster. He described roughly 1,000 individual machine failures, thousands of disk failures and about 20 rack failures. At that scale, partial failure is the steady state. Netflix's Chaos Monkey (introduced around 2010-2011, open-sourced in 2012) kills production instances at random, so every service is forced to survive it. The classic victim is a remote call written like a local function call, with no timeout. It hangs forever when the peer is half-alive.`,
      section: "partial-failure",
    },
    {
      id: "gray-failure",
      term: "Gray failure",
      def: `In a gray failure, a component slows down, drops some requests or fails for some clients, but still passes its health checks. That disagreement is <strong>differential observability</strong>: the failure detector sees "healthy" while users see "broken".`,
      problem: `Failure detectors built for clean crashes miss half-working components. These cause many real cloud incidents and confuse failover logic.`,
      why: `Health checks look at the system from a different angle than real traffic does. Say a node answers heartbeats, but its disk takes 10 s per write. The detector thinks it's fine and every client thinks it's dead, so failover never starts. The opposite can happen too: one observer's bad link makes it accuse a healthy node. Partial failure is often partial even inside one component. To catch it, use request-level signals, meaning the latency percentiles and error rates that callers see, and use several observers rather than a single ping.`,
      ex: `Huang et al. at Microsoft named the pattern in "Gray Failure: The Achilles' Heel of Cloud-Scale Systems" (HotOS 2017). They argued that failures like this, not clean crashes, are behind many cloud incidents. Typical cases include a network card (NIC) that drops a fraction of packets and a disk with a slow region. Another is a service that fails only for requests arriving from one rack. Service meshes such as Envoy add outlier detection for exactly this reason: they eject hosts that return consecutive errors.`,
      section: "partial-failure",
    },

    // --- unreliable-networks ---
    {
      id: "unreliable-networks",
      term: "Unreliable networks",
      def: `In a shared-nothing system, nodes have their own memory and storage and can only talk by sending messages. Their <strong>asynchronous packet network</strong> makes no promise that messages will arrive or when. A message can get lost, arrive late, arrive twice or arrive out of order. TCP retransmits, deduplicates and orders bytes <em>within one connection</em>, but it puts no bound on delay. A TCP acknowledgment only means the remote kernel received the bytes, not that the application processed the request. When a connection breaks, you don't know how much the peer handled.`,
      problem: `Code written as if a remote call were a local function call treats silence as failure. It retries a charge that already went through, or fails over from a node that was only slow. Without shared memory, a missing reply is the only evidence a sender gets, and it is ambiguous.`,
      why: `When a request gets no reply, the sender can't tell six cases apart. The request was lost or is queued. The node crashed or is paused. The reply was lost or is delayed. In most of them the work was done or will be done. Even a crash can strike just after the side effect. The only honest state is <strong>outcome unknown</strong>. So retries must be idempotent, meaning safe to repeat (<a href="#/ch12/concepts/idempotence-via-operation-ids">Chapter 12</a>). And the application must confirm success, not the transport (the <a href="#/ch12/concepts/end-to-end-argument">end-to-end argument</a>).`,
      ex: `Network faults are common even inside one company's datacenter. Switches get misconfigured (human error is a leading cause, and redundant gear doesn't protect against it). NICs can fail in one direction only. A switch software upgrade can delay packets for more than a minute while the topology reconverges. Sharks even bite undersea cables. Since 2013, Jepsen has shown real databases losing acknowledged writes when partitions are injected. By default, Linux keeps retransmitting on an established TCP connection for about 15 minutes (<code>tcp_retries2 = 15</code>) before giving up. So applications need their own, much shorter timeouts.`,
      section: "unreliable-networks",
    },
    {
      id: "network-partition",
      term: "Network partition (split)",
      def: `A network partition, also called a <strong>netsplit</strong>, cuts off communication between groups of nodes in a cluster. Nodes in the same group can still reach each other. Partitions can be <strong>partial</strong>: A reaches B and B reaches C, but A can't reach C. They can also be <strong>one-directional</strong>: A's messages reach B, but B's replies don't reach A. The term has nothing to do with data partitioning or sharding (<a href="#/ch6/concepts/partition">Chapter 6</a>).`,
      problem: `Network faults can cut a cluster into groups that can't talk to each other, and each group may conclude the other is dead.`,
      why: `If each side acts on its own conclusion, for example by electing its own leader, you get <strong>split brain</strong> (<a href="#/ch5/concepts/split-brain">Chapter 5</a>). The cure is to let only the side holding a majority make decisions, and to fence off anything the other side might still do. Partial partitions are the nastiest kind. Different nodes see different truths, so the cluster has no single view of who is up, and leader elections can flap back and forth indefinitely.`,
      ex: `GitHub, October 21, 2018: the US East Coast network hub lost connectivity to the primary East Coast data center for 43 seconds. The automated failover tool (Orchestrator) responded by promoting West Coast database primaries. Each coast now had writes the other side hadn't seen, and GitHub ran degraded for 24 hours and 11 minutes. Alquraan et al. (OSDI 2018) studied 136 partition-induced failures in 25 widely used systems. 80% of them had catastrophic effects, most often data loss, and 29% were triggered by partial partitions.`,
      section: "unreliable-networks",
    },
    {
      id: "two-generals-problem",
      term: "Two Generals problem",
      def: `If two parties can only talk over a channel that may lose messages, they can never both be certain they agree on a plan. Whoever sends the last message can't know it arrived, and any acknowledgment becomes a new last message. No finite number of acknowledgments solves it. Nobody lies here. Lying is the separate <strong>Byzantine Generals</strong> problem.`,
      problem: `This is why a sender on an unreliable network can never reach certainty about the outcome by messaging alone. Real systems use retries with idempotency, status queries and later reconciliation instead.`,
      why: `A third or fourth acknowledgment can't settle the question, because the final message is always unconfirmed. Practical systems retry for at-least-once delivery and handle repeats safely, either through idempotent processing or by deduplicating by request ID. Timeouts limit how long callers wait, and a durable "pending" state lets the system check and settle the outcome later. Keep this problem apart from the Byzantine Generals problem, where messages arrive but some generals lie. Also keep it apart from FLP, which combines asynchrony with crashes (<a href="#/ch9/concepts/flp-impossibility">Chapter 9</a>).`,
      ex: `A checkout service whose call to a payment provider times out is in a Two Generals situation. That is why Stripe-style APIs accept an <code>Idempotency-Key</code> header and deduplicate retries. It is also why the order sits in "payment pending" until a status query or webhook settles it. Two-phase commit (<a href="#/ch9/concepts/two-phase-commit">Chapter 9</a>) doesn't escape the problem either. A participant that voted yes must wait, possibly indefinitely, if the coordinator's decision never reaches it.`,
      section: "unreliable-networks",
    },

    // --- timeouts-and-delays ---
    {
      id: "timeouts",
      term: "Timeouts",
      def: `A timeout is how long a node waits for a reply before it <em>assumes</em> the other node is dead. It's the only general failure detector, but it can't prove a node is dead. Set it <strong>too long</strong> and users wait or see errors while a dead node goes unnoticed. Set it <strong>too short</strong> and healthy but slow nodes get declared dead (false positives).`,
      problem: `Systems must detect dead nodes so they can fail over or stop routing to them. The only universal signal is a reply that doesn't arrive in time.`,
      why: `Suppose the network guaranteed a maximum delay d and every server answered within r. Then a timeout of 2d + r would be exactly right. Real networks and servers have <strong>unbounded delays</strong>, so no timeout is "correct". Either choose one from measured round-trip-time distributions, including peak load, GC pauses and batch jobs, or adapt it automatically (φ accrual). Watch out for false positives. If you retry and the "dead" node still finishes, the action can happen twice. Moving its load onto nodes that are already struggling can trigger a <a href="#/ch1/concepts/cascading-failure">cascading failure</a>.`,
      ex: `AWS EBS, April 21, 2011 (US-East): after a network configuration change, many EBS nodes lost contact with their replicas at once. They all searched for space to re-mirror. This "re-mirroring storm" exhausted capacity and left some volumes impaired for days. Amazon DynamoDB, September 20, 2015: the storage servers' requests for membership data from a metadata service timed out. The membership data had grown large. The servers took themselves out of service and retried, which kept the metadata service overloaded for hours.`,
      section: "timeouts-and-delays",
    },
    {
      id: "queueing-delays",
      term: "Unbounded delays (queueing)",
      def: `In a packet network, message delay has no fixed upper bound, because packets and requests wait in queues. The queues are the sender's TCP send buffer, switch output queues, the receiver's OS run queue, the hypervisor and the application's thread pool. A lost packet adds more delay when it is retransmitted.`,
      problem: `You can't compute a "correct" timeout (like 2d + r) because d isn't bounded, and delays grow exactly when the system is busiest.`,
      why: `Queueing is why "slow" is so often mistaken for "dead", and why the mistake comes at the worst moment. As utilization approaches 100%, queue lengths and latency grow sharply. Heartbeats then miss their deadlines exactly when the cluster is busiest. In multi-tenant clouds the queues are shared with <strong>noisy neighbors</strong>, such as another customer's batch job saturating a link or CPU. The variability is outside your control. A dropped packet that TCP retransmits shows up to the application as nothing but extra delay.`,
      ex: `When several senders target one switch port, its output queue fills. Once it is full, packets are dropped and must be retransmitted. If all cores on the receiver are busy, the OS queues the incoming request. A hypervisor can deschedule a VM for tens of milliseconds, and incoming data is buffered meanwhile. Latency-sensitive apps such as VoIP and video calls use UDP precisely because a retransmitted packet that arrives too late is worthless. They fill the gap (with silence, say) instead of waiting.`,
      section: "timeouts-and-delays",
    },
    {
      id: "phi-accrual-failure-detector",
      term: "φ accrual failure detector",
      def: `A φ accrual detector learns how far apart a node's heartbeats usually arrive, then scores how unusual the current wait is. The system declares the node down when the <strong>suspicion level</strong> φ crosses a threshold. Under the model, φ is roughly −log<sub>10</sub> of the chance that a heartbeat would be this late. So φ = 8 means a chance of about 10<sup>−8</sup>. Hayashibara et al. introduced this continuous score in 2004 as an alternative to a yes/no timeout.`,
      problem: `A fixed timeout is wrong whenever conditions change: too twitchy under load, too slow when the network is quiet.`,
      why: `It makes the timeout follow reality. When the network gets jittery, the learned distribution widens and the detector waits longer. When it is quiet, crashes are detected faster. Be careful, though: φ is not the probability that the node is dead. It is only as good as the assumed distribution, which is normal in the original paper and Akka, and exponential in Cassandra. Real delays are heavy-tailed (very long delays happen more often than the model expects), so the model is overconfident. That is one reason thresholds of 8 or more are common.`,
      ex: `Apache Cassandra's gossip layer uses it. <code>phi_convict_threshold</code> defaults to 8, and operators raise it on jittery networks, such as some cloud environments. Akka Cluster uses the normal-distribution variant. TCP's retransmission timeout is adaptive in the same spirit: a smoothed round-trip time (RTT) plus four times the RTT's mean deviation.`,
      section: "timeouts-and-delays",
    },
    {
      id: "circuit-vs-packet-switching",
      term: "Circuit vs. packet switching",
      def: `A <strong>circuit</strong>, as in the classic telephone network (ISDN, for example), reserves fixed bandwidth along the whole route for the duration of a call. Delay is bounded and nothing queues. <strong>Packet switching</strong> (Ethernet/IP) shares links dynamically, packet by packet. It uses capacity efficiently, but packets queue, so delay varies.`,
      problem: `This is why datacenter networks can't promise a deadline. Bounded latency would need static reservation, which wastes capacity on bursty traffic.`,
      why: `Bounded delay is technically available, but it costs utilization. A circuit sized for a burst sits idle most of the time, and a small one makes transfers needlessly slow. Bursty traffic such as web pages, file transfers and replication streams has no fixed bandwidth need. It just wants to finish fast, and TCP adapts its rate to whatever capacity is free. So <strong>variable delay is the price of high utilization</strong>. It's a cost decision, not a law of nature, and the same trade-off appears in CPU scheduling and multi-tenancy.`,
      ex: `An ISDN line runs at a fixed 4,000 frames per second. A call is allocated 16 bits in each frame in each direction, which gives a guaranteed 64 kbit/s with no queueing. Packet networks can approximate circuits with quality of service (prioritization and scheduling) plus admission control. ATM and InfiniBand (link-level flow control) went part of the way. But no such guarantees are offered in today's multi-tenant datacenters, public clouds or the internet.`,
      section: "timeouts-and-delays",
    },

    // --- two-clocks ---
    {
      id: "monotonic-vs-time-of-day-clocks",
      term: "Monotonic vs time-of-day clocks",
      def: `A <strong>time-of-day clock</strong> tells you what time it is. A <strong>monotonic clock</strong> never goes backward, so you can use it to measure how much time passed.<br><br>Wall clocks like Linux <code>CLOCK_REALTIME</code> and Java <code>System.currentTimeMillis()</code> report time as seconds since the Unix epoch, ignoring leap seconds. NTP, the Network Time Protocol, synchronizes the wall clock and may <em>step</em> it, or jump it backward or forward.<br><br>Examples of monotonic clocks include <code>CLOCK_MONOTONIC</code> and <code>System.nanoTime()</code>. NTP may <em>slew</em> a monotonic clock, or change its rate by up to 0.05%, but it never makes the clock jump. A reading on its own, such as time since boot, doesn't tell you what time it is.`,
      problem: `Measuring durations with the wall clock breaks when NTP steps the clock or a leap second repeats. And timestamps from the monotonic clock mean nothing to another machine.`,
      why: `The two clocks answer different questions. "How long did this take?" needs the monotonic clock. That covers timeouts, latencies and a lease countdown on one machine, because a wall-clock step can make an elapsed time negative or huge. "When did this happen?" needs the wall clock, but only to the accuracy of its synchronization. Comparing monotonic readings across machines is meaningless. One Linux detail: <code>CLOCK_MONOTONIC</code> doesn't advance while the system is suspended, but <code>CLOCK_BOOTTIME</code> does.`,
      ex: `Cloudflare, January 1, 2017: during the leap second, its Go DNS service, RRDNS, computed a duration from wall-clock readings and got a negative value. It passed that value to <code>rand.Int63n</code> and panicked, so some DNS resolutions failed. Go had no monotonic clock API then, so the patch just kept negative values out. Partly prompted by this incident, Go 1.9 (August 2017) made <code>time.Now()</code> carry a monotonic reading. That makes <code>time.Since</code> and <code>Sub</code> immune to wall-clock steps.`,
      section: "two-clocks",
    },
    {
      id: "clock-skew-ntp-drift",
      term: "Clock skew & NTP drift",
      def: `Each machine's clock uses a quartz oscillator that runs slightly fast or slow, a rate error called <strong>drift</strong> that varies with temperature. As clocks drift, their readings disagree, and that difference is called <strong>skew</strong>. The Network Time Protocol (NTP) periodically corrects clocks using servers that get their time, ultimately, from GPS or atomic clocks. Network delay to those servers limits how accurate the correction can be.`,
      problem: `Each machine's quartz clock drifts, and NTP can only correct it as accurately as the network allows, so "now" differs between machines.`,
      why: `A drifting clock doesn't crash anything, but it can quietly reorder events and lose data. The book says Google assumes 200 ppm (parts per million) of drift. That's about 6 ms if you resync every 30 s, or about 17 s if you resync once a day. One experiment measured NTP over the internet at a minimum error of about 35 ms, with occasional spikes near 1 s.<br><br>Other things go wrong too. NTP may refuse to sync, or step a clock that is too far off. A node accidentally firewalled off from NTP drifts unnoticed. A VM paused by its hypervisor sees its clock jump forward on resume. So monitor clock offsets on every node and evict nodes that drift too far.`,
      ex: `High accuracy is possible, at a price. The EU's MiFID II rules require high-frequency trading firms to keep clocks within 100 microseconds of UTC. That takes GPS receivers, the Precision Time Protocol (PTP) and careful monitoring. Cloud providers now sell similar precision. AWS offers microsecond-accurate time on supported EC2 instances (2023), and its ClockBound daemon reports time with an error bound. Clocks on devices you don't control can be deliberately wrong, since users change the date to get around time limits in games. Never trust them for anything important.`,
      section: "two-clocks",
    },
    {
      id: "leap-second-smearing",
      term: "Leap seconds and smearing",
      def: `A <strong>leap second</strong> makes one UTC minute 59 or 61 seconds long, so that civil time keeps tracking Earth's rotation. <strong>Smearing</strong> spreads the extra second over many hours by running clocks very slightly slow. Software then never sees 23:59:60 or a repeated second. In 2022 the international standards conference (the CGPM) resolved that, by or before 2035, UTC may drift more than a second from Earth-rotation time. That in effect ends new leap seconds.`,
      problem: `Software assuming every minute has 60 seconds, or that time never repeats, failed in the 2012 and 2016/17 leap seconds.`,
      why: `Unix time pretends every day has exactly 86,400 seconds. So during a leap second the wall clock must repeat or stall for a second, and code that assumes time never goes backward breaks. Smearing hides the event. But a smearing NTP server and a non-smearing one disagree by up to a second during the smear, so a client must not mix them. Leap seconds are being phased out, but the lesson outlives them: the wall clock is not a monotonic counter.`,
      ex: `June 30, 2012: a Linux kernel timer bug, triggered by the leap second, sent many Java and MySQL processes into high CPU usage. Reddit and Mozilla were among the sites affected. Google smears linearly over 24 hours, noon to noon UTC, and its public NTP service serves smeared time. In November 2022 the General Conference on Weights and Measures (CGPM, Resolution 4) decided that UT1−UTC may exceed one second by or before 2035. In effect, that ends new leap seconds.`,
      section: "two-clocks",
    },

    // --- ordering-by-timestamps ---
    {
      id: "physical-vs-logical-clocks",
      term: "Physical vs. logical clocks",
      def: `<strong>Physical clocks</strong> (time-of-day and monotonic) measure elapsed seconds. <strong>Logical clocks</strong> are counters carried on messages. They capture only the relative order of events, so clock skew doesn't affect them. Lamport timestamps and version vectors are examples.`,
      problem: `Ordering events by physical timestamps, as <a href="#/ch5/concepts/last-write-wins">last-write-wins</a> does, silently loses data when clocks are skewed. Logical clocks give a safe order without trusting time.`,
      why: `Ordering only needs "before or after". A counter that travels with messages respects causality without trusting any clock, because a cause always gets a smaller value than its effects. Know which tool does what. <a href="#/ch9/concepts/lamport-timestamps">Lamport timestamps</a> (Chapter 9) give a total order that is consistent with causality, but they can't tell you that two events were concurrent. <a href="#/ch5/concepts/concurrent-writes-version-vectors">Version vectors</a> (Chapter 5) can detect concurrency. <strong>Hybrid logical clocks</strong>, or HLC, bridge the two. An HLC is a physical timestamp that gets bumped past any larger timestamp a message carries. Causally later events therefore always get larger timestamps, while staying close to wall time.`,
      ex: `Riak tracks concurrent writes with (dotted) version vectors. It keeps the conflicting values as siblings instead of discarding one. CockroachDB and YugabyteDB timestamp transactions with hybrid logical clocks. Twitter's Snowflake IDs (2010) pack a 41-bit millisecond timestamp, a 10-bit worker ID and a 12-bit sequence into 64 bits. They are roughly time-sortable, but they inherit clock skew and are not consistent with causality. The original implementation refuses to issue IDs if it sees its clock move backward.`,
      section: "ordering-by-timestamps",
    },
    {
      id: "clock-confidence-interval",
      term: "Clock confidence interval",
      def: `A clock confidence interval is the range of times the clock reading could mean, from <em>earliest</em> to <em>latest</em>. The range depends on drift since the last sync, the time source's own error and the network round-trip time. Most clock APIs hide that range and return a single number that looks more precise than it is.`,
      problem: `Comparing two timestamps whose uncertainty intervals overlap says nothing about which event came first, yet systems do it routinely.`,
      why: `A timestamp printed with microsecond digits may be off by tens of milliseconds. Two events can be ordered by time only if their intervals don't overlap. The width of the interval can be computed. For a GPS receiver or atomic clock, it comes from the manufacturer's error range. For an NTP-synced clock, it is the quartz drift since the last sync, plus the server's own uncertainty, plus the round-trip time. Because <code>clock_gettime()</code> and friends return one number, systems silently treat a guess as a fact.`,
      ex: `Google's TrueTime returns the interval explicitly as <code>[earliest, latest]</code>. AWS's open-source ClockBound daemon gives EC2 applications a similar bounded reading. NTP clients such as chrony track their own error estimates, and root delay and dispersion appear in <code>chronyc tracking</code>. Ordinary time APIs never return them to the application.`,
      section: "ordering-by-timestamps",
    },
    {
      id: "google-truetime-bounded-uncertainty",
      term: "Google TrueTime / bounded uncertainty",
      def: `With Spanner's TrueTime API, <code>TT.now()</code> returns a range <code>[earliest, latest]</code>. The range is guaranteed to contain the true time if the clocks stay within the assumed drift bound.<br><br>A read-write transaction picks a commit timestamp s = <code>TT.now().latest</code>. It waits until <code>TT.now().earliest</code> &gt; s, so s is safely in the past before the commit becomes visible. That's <strong>commit wait</strong>: about 2ε, where ε is the clock's uncertainty.`,
      problem: `Timestamps from imperfect clocks can't safely order events across datacenters, and a global counter doesn't scale. Spanner needed timestamps that respect real-time order.`,
      why: `Making the uncertainty explicit turns timestamps into something you can reason about: if two intervals don't overlap, the order is certain. The cost of waiting is proportional to the uncertainty ε, so Google keeps ε small. Each datacenter has GPS receivers and atomic clocks (the "time masters"), and every machine runs a time daemon that polls them. The book says clocks stay within about 7 ms. The 2012 paper shows ε varying in a sawtooth between roughly 1 and 7 ms between synchronizations. The guarantee depends on an assumed drift bound, so Spanner monitors clocks and evicts machines whose clocks misbehave.`,
      ex: `Spanner (OSDI 2012) uses TrueTime timestamps for lock-free snapshot reads across datacenters and for externally consistent read-write transactions. Cloud Spanner exposes the same design. The book (2017) called clock-based transaction ordering an area of active research outside Google. CockroachDB and YugabyteDB take a cheaper route. They use hybrid logical clocks and a configured maximum clock offset, which is 500 ms by default in CockroachDB, instead of special hardware.`,
      section: "ordering-by-timestamps",
    },
    {
      id: "commit-wait",
      term: "Commit wait",
      def: `In Spanner, a read-write transaction first chooses a commit timestamp s = <code>TT.now().latest</code>. It waits about 2ε, until <code>TT.now().earliest</code> &gt; s, and only then makes its commit visible. Any transaction that starts after that commit is visible gets a larger timestamp, no matter where it runs.`,
      problem: `Timestamps from imperfect clocks can put a later transaction before an earlier one. Waiting out the uncertainty restores real-time order (external consistency).`,
      why: `Commit wait makes timestamp order match real-time order. If T2 starts after T1's commit became visible, T2's timestamp is larger, whatever each machine's clock error is within ±ε. That is <strong>external consistency</strong>, also called strict serializability (serializable plus real-time order; compare <a href="#/ch9/concepts/linearizability">linearizability</a>). The price is roughly 2ε of extra latency on every read-write commit. Part of it is hidden because the wait overlaps with Paxos replication. Read-only transactions don't commit-wait. And correctness rests on the clock bound: if a clock's real error exceeds ε, the ordering guarantee breaks.`,
      ex: `With ε around 4 ms, a read-write commit waits about 8 ms. With plain NTP the uncertainty is tens of milliseconds and the spikes are unbounded. The same trick would cost tens of milliseconds per commit and still wouldn't be safe, which is why Spanner needed dedicated time hardware.<br><br>CockroachDB avoids commit wait. Instead, a read that finds a value with a timestamp inside its uncertainty window restarts at a higher timestamp. A node also shuts itself down if its clock drifts too far from the others (the documented figure is roughly 80% of the 500 ms maximum offset). It needs no special hardware, but it doesn't promise Spanner's full real-time ordering for unrelated transactions.`,
      section: "ordering-by-timestamps",
    },

    // --- process-pauses ---
    {
      id: "lease",
      term: "Lease",
      def: `A lease is a lock with a timeout. The holder has exclusive rights until the lease expires, unless it renews it first. If the holder crashes, the lease frees itself and someone else can take over.`,
      problem: `A plain lock held by a crashed node would block everyone forever. A lease fixes that, but it is only safe if the holder notices when it expires. Pauses and clock jumps can prevent that, which is why leases need fencing tokens.`,
      why: `A lease ties exclusivity to time, so it is only as safe as the holder's sense of time. The obvious "check lease, then act" loop has two flaws. First, comparing an absolute expiry time set by another machine depends on synchronized clocks. That one is fixable. The holder starts its own monotonic timer <em>before</em> sending the request and gives up early by a margin. The grantor counts from the grant and waits the full duration plus a margin before re-granting. This needs only a bound on relative clock rates.<br><br>Second, the holder can be paused between the check and the action. The holder can't fix that at all, which is why leases need <strong>fencing tokens</strong>.`,
      ex: `Chubby and ZooKeeper sessions are leases. ZooKeeper deletes a dead client's ephemeral znodes when its session times out, which is how its lock and leader-election recipes free up. Kubernetes controllers elect a leader through a Lease object. The client-go leaderelection package has no fencing and says it can't guarantee that only one client does the leader's work. Raft-based systems that serve reads from a leader lease rely on the same bounded clock-drift assumption.`,
      section: "process-pauses",
    },
    {
      id: "process-pauses",
      term: "Process pauses (GC, VM pauses)",
      def: `Any thread can be stopped at any line of code, for any length of time. It won't notice until it next reads a clock. Causes include stop-the-world garbage collection, VM suspend or live migration, and hypervisor <strong>steal time</strong>, when the CPU goes to other VMs. Others are synchronous disk or network-disk I/O (even a Java classloader lazily loading a class), swapping, <code>SIGSTOP</code>/<code>SIGCONT</code>, and a laptop lid being closed.`,
      problem: `Code that checks a condition (is my lease valid?) and then acts assumes little time passes in between. Any thread can be frozen for seconds or minutes at any line.`,
      why: `While the process is frozen, the rest of the cluster carries on. Peers time out, declare it dead and hand its lease or leadership to someone else. When it resumes, it believes no time passed. A node that checked at 09:59:55 that its lease runs until 10:00:00 can pause for 15 s and write at 10:00:10 with no lease at all. On one machine, mutexes, semaphores and atomic operations protect against arbitrary context switches. Across a network there is no shared memory, so correctness must never depend on "nothing happened between my check and my action".`,
      ex: `HBase's troubleshooting guide warns that a GC pause longer than the ZooKeeper session timeout gets a RegionServer declared dead. When it wakes and reports in, it receives a <code>YouAreDeadException</code> and aborts. The book notes that HBase once had exactly the expired-lease bug. Discord (2020) saw latency spikes roughly every two minutes in a Go service, because the Go runtime forced a GC at least that often. Discord rewrote it in Rust. Low-pause collectors (ZGC, production-ready in JDK 15, and Shenandoah) cut GC pauses to around a millisecond or less. But VM migration, steal time, page faults and I/O stalls still freeze any process.`,
      section: "process-pauses",
    },
    {
      id: "hard-real-time",
      term: "Hard real-time systems",
      def: `Hard real-time systems have guaranteed response deadlines. Airbag controllers, flight control and rockets are examples. They run on real-time operating systems with guaranteed CPU scheduling. They also have documented worst-case execution times, restricted dynamic memory allocation and extensive testing. Real-time does not mean high throughput.`,
      problem: `This shows what it would take to rule out process pauses, and why that is too expensive and restrictive for typical server-side data systems.`,
      why: `Ruling out pauses would take guaranteed CPU time slices and libraries with documented worst-case timing. It would also take little or no dynamic allocation (or a real-time GC), plus enormous measurement and testing. That is affordable for an airbag, not for a database on commodity cloud VMs. Real-time systems often have <em>lower</em> throughput, because they put timeliness first. Server software therefore limits pauses rather than eliminating them, and stays correct when they happen anyway.`,
      ex: `Some latency-sensitive trading systems treat GC like a planned outage. The runtime warns that a collection is due, and the load balancer stops sending that node new requests. In-flight requests drain, and the node collects with nothing outstanding. A variant uses the GC only for short-lived objects. It restarts processes on a rolling schedule (like a rolling upgrade) before a full GC is ever needed. Both shrink pauses. Neither makes a protocol safe against them.`,
      section: "process-pauses",
    },

    // --- truth-by-majority ---
    {
      id: "truth-is-defined-by-the-majority",
      term: "Truth is defined by the majority (quorum)",
      def: `A node can't trust its own view of the situation, so decisions are made by a <strong>quorum</strong>. That is usually a strict majority of the configured voting members: q = ⌊n/2⌋ + 1. Any two majorities share at least one node, so only one majority can exist at a time. That means at most one side of a partition can decide. With n = 2f + 1 nodes, you tolerate f failures.`,
      problem: `A node can be wrong about itself (semi-disconnected, paused) and about others. Letting each node act on its own view leads to split brain.`,
      why: `The quorum's verdict overrides every node's own belief. A semi-disconnected node that can receive but not send is declared dead while it feels fine. A node waking from a long GC pause must accept that it was replaced. Majorities handle crashed, partitioned, slow and confused nodes, but they assume nodes are <strong>honest</strong>. Tolerating liars needs 3f + 1 nodes (Byzantine faults).<br><br>Count the majority over all configured voters, never over the nodes currently reachable. Computing it over live nodes is exactly how split brain is built. Even sizes add nothing. Four nodes need 3 votes and survive only 1 failure, and a 2|2 split leaves nobody able to decide (safe, but not live).`,
      ex: `etcd recommends odd cluster sizes (3 or 5). Five members tolerate 2 failures, and a 6th raises the quorum to 4 without adding tolerance. A MongoDB primary that can no longer see a majority of voting members steps down, so a partitioned minority stops accepting writes. Before 7.0, Elasticsearch operators had to set <code>discovery.zen.minimum_master_nodes</code> to a majority, and getting it wrong allowed two masters. Elasticsearch 7.0 (2019) replaced the setting with automatically managed voting configurations.`,
      section: "truth-by-majority",
    },

    // --- fencing-tokens ---
    {
      id: "fencing-token",
      term: "Fencing token",
      def: `A fencing token is a number that increases with every grant. The lock service returns it along with a lock or lease, and the holder sends it with every write. The protected resource remembers the highest token it has seen and <strong>rejects any lower one</strong>. An equal token is the current holder writing again, so it is accepted. The check must be atomic with the write.`,
      problem: `A lease holder can be paused past expiry and wake up believing it still holds the lock. Neither the lock service nor the client can prevent its stale write, so the resource must.`,
      why: `The resource is the only place that can enforce the safety check. Say client 1 gets token 33 and pauses. Its lease expires, and client 2 gets token 34 and writes. When client 1 wakes up and tries to write with 33, storage rejects the write because it has already seen 34. The lock service can't stop a client it can't reach, and the client doesn't know it slept. Fencing protects against nodes acting <em>in error</em> (zombies), not against malicious ones that forge tokens. Side effects that can't check a token, such as an email or a charge through a third party, can't be fenced. They need idempotency instead.`,
      ex: `With ZooKeeper, the zxid or a znode's cversion can be used as the token, because both increase monotonically. Chubby hands out <strong>sequencers</strong> (lock name, mode, generation number). For servers that can't check them, it falls back to a lock-delay. Kafka rejects a zombie transactional producer with <code>ProducerFencedException</code> once a newer epoch exists. Brokers also ignore a controller with a stale epoch. Raft terms play the same role (<a href="#/ch9/concepts/epoch-numbering">Chapter 9</a>). In SQL, it looks like this: <code>UPDATE ... SET fence = :token WHERE id = :id AND fence &lt;= :token</code>.`,
      section: "fencing-tokens",
    },

    // --- byzantine-faults ---
    {
      id: "byzantine-fault",
      term: "Byzantine fault",
      def: `A <strong>Byzantine fault</strong> means a node can behave in any way, rather than just crashing or running slowly. It might send corrupted or contradictory messages, lie about its state or act maliciously. A system is Byzantine fault-tolerant (BFT) if it keeps working correctly even when some nodes behave that way. Most BFT algorithms need more than two-thirds of the nodes to be honest. To tolerate f faults, they need n ≥ 3f + 1 nodes, versus 2f + 1 for crash faults.`,
      problem: `Fencing and majorities assume nodes may be wrong but never lie. With untrusted participants or corrupted hardware, a node may send fake tokens or contradictory messages.`,
      why: `Datacenter systems usually don't pay for BFT. One organization controls every node, and radiation-induced memory corruption is rare at ground level. BFT protocols also need more nodes and more messages. Classic PBFT exchanges O(n<sup>2</sup>) messages per decision, while newer protocols such as HotStuff are linear in the common case. BFT doesn't save you from a bug present in every replica either, because that needs independently written implementations. An attacker who can break one identical node can probably break them all. So authentication, access control and encryption remain the main defense. Web apps don't need BFT for untrusted browsers either, because the server is the authority and validates every input.`,
      ex: `Lamport, Shostak and Pease showed in 1982 that with unsigned, or "oral", messages, three generals can't tolerate one traitor. Signed messages change the bound. The Space Shuttle flew four computers running identical primary flight software, which voted to catch hardware faults. A fifth computer ran independently developed backup flight software, because identical copies can't out-vote a shared bug. Bitcoin reaches agreement among untrusted parties with proof-of-work, not PBFT. PBFT-style protocols appear in some permissioned and proof-of-stake systems, for example Tendermint, now called CometBFT.`,
      section: "byzantine-faults",
    },
    {
      id: "weak-lying",
      term: "Weak forms of lying",
      def: `Weak lying is when you get bad data even though nobody is trying to deceive you. A corrupted packet can slip past TCP/UDP checksums, or bits can flip in memory or on disk. Buggy or misconfigured nodes and malformed user input can also send you bad data. Check data with application-level checksums, validate inputs and discard outliers, as NTP clients do when they query several servers.`,
      problem: `Full Byzantine fault tolerance is too costly for a datacenter, but cheap checks catch the corruption that really happens.`,
      why: `Bits do flip and bugs do produce garbage, and TCP's 16-bit checksum is weak. Corruption introduced inside a router, a NIC driver or memory, before a checksum is computed, passes every link-level check. Cheap end-to-end checks catch most of it. The application verifies checksums on messages and stored data. It strictly validates sizes and formats. Where several independent sources exist, it uses voting or outlier rejection. This is the pragmatic middle ground between "trust everything" and full BFT.`,
      ex: `Amazon S3, July 20, 2008: a single corrupted bit in a few internal gossip messages about server state left them parseable but wrong. The bad state spread through the system and caused a multi-hour outage, and Amazon added checksums to those messages. NTP clients query several servers, check that most agree on a time range, and discard outliers. At hyperscale, Google ("Cores that don't count", HotOS 2021) and Meta ("Silent Data Corruptions at Scale", 2021) found CPUs that occasionally compute wrong results with no error signal. That is a hardware lie that only end-to-end verification catches.`,
      section: "byzantine-faults",
    },

    // --- system-models ---
    {
      id: "synchronous-vs-partially-synchronous-vs-asynchronous-models",
      term: "Synchronous vs partially synchronous vs asynchronous models",
      def: `These are three timing models an algorithm may assume. <strong>Synchronous</strong>: network delay, process pauses and clock error all have <em>known upper bounds</em> (bounded, not zero). <strong>Partially synchronous</strong>: those timing limits usually hold, but the system can sometimes exceed them by any amount. <strong>Asynchronous</strong>: no timing assumptions at all, not even a clock, so timeouts are impossible.`,
      problem: `To claim an algorithm is correct, you must state what it may assume about timing. Assuming bounded delays is unrealistic, and assuming nothing makes timeouts impossible.`,
      why: `Partial synchrony is the realistic model for networks with unbounded queueing and GC pauses. Raft, Paxos and ZooKeeper's Zab are designed for it. They keep <strong>safety even under full asynchrony</strong>. They need the system to behave synchronously for a while only to make progress, such as electing a leader or committing entries. An algorithm that is correct only in the synchronous model breaks on the first long pause. One example is an algorithm that trusts a lease timeout alone for mutual exclusion. Don't confuse the synchronous <em>model</em>, which is a set of assumptions, with a synchronous <em>network</em>, meaning bounded-delay circuits. They are related ideas but different things.`,
      ex: `The 2016 Redlock debate was a disagreement about the system model. Martin Kleppmann argued that Redlock's safety depends on bounded network delay, pauses and clock error, which is a synchronous model. Redis author Salvatore Sanfilippo replied that such bounds are reasonable in practice. The Raft paper states the design rule outright: safety must not depend on timing, and timing (an election timeout well above the broadcast time) affects only availability.`,
      section: "system-models",
    },
    {
      id: "crash-stop-vs-crash-recovery-vs-byzantine",
      term: "Crash-stop vs crash-recovery vs Byzantine",
      def: `These are node-failure models, from most to least benign. <strong>Crash-stop</strong>: a node fails only by halting and never comes back. <strong>Crash-recovery</strong>: nodes may crash and restart after an unknown time. Data on stable storage survives, but in-memory state is lost. <strong>Byzantine</strong>: nodes may do anything, including lie.`,
      problem: `Algorithms need an explicit assumption about how nodes fail; protocols built for one model are wrong or wasteful in another.`,
      why: `Each step toward Byzantine makes protocols harder and more expensive. Tolerating f crash faults with majorities takes 2f + 1 nodes. Tolerating f Byzantine faults typically takes 3f + 1. Crash-recovery with partial synchrony is the workhorse model for real systems. Its weak spot is the "stable storage survives" assumption. Disks corrupt data, and firmware bugs make drives vanish after a reboot. A node that forgets data it promised to keep (<strong>amnesia</strong>) breaks the quorum-overlap arguments. So real implementations still need code for the "impossible" case, even if all it does is log loudly and stop for an operator.`,
      ex: `Ganesan et al. injected a single file-system fault on one node ("Redundancy Does Not Imply Fault Tolerance", FAST 2017). They found data loss or unavailability in widely used systems, including Redis, ZooKeeper, Cassandra, Kafka and MongoDB. Raft and Paxos assume crash-recovery, so votes and log entries are persisted before a node answers. PBFT-style protocols assume Byzantine nodes. Crash-stop is mostly a simplifying abstraction, since real nodes usually restart.`,
      section: "system-models",
    },
    {
      id: "system-model-safety-liveness",
      term: "System model & safety/liveness",
      def: `A <strong>system model</strong> states what an algorithm may assume about timing and faults. Correctness is a set of properties that must hold in every situation the model allows. A <strong>safety</strong> property says nothing bad happens. If it is violated, you can point at the moment it broke, and the violation can't be undone. A <strong>liveness</strong> property says something good eventually happens. It may not hold at a given moment, but it can always still be satisfied later.`,
      problem: `"Correct" is meaningless until you say which properties must hold and under which faults. Separating safety from liveness lets an algorithm stall safely instead of returning wrong answers.`,
      why: `Distributed algorithms usually require safety <em>always</em>, even if every node crashes or the whole network fails. They promise liveness only under conditions, such as a majority of nodes being up and the network eventually healing. Properties containing "eventually" are liveness properties, and <a href="#/ch5/concepts/eventual-consistency">eventual consistency</a> is one. Proofs establish correctness within the model. Testing catches implementation bugs and mismatches between the model and reality. That includes Jepsen, fault injection, deterministic simulation and model checking.`,
      ex: `Take a fencing-token service. Two properties are safety. <strong>Uniqueness</strong>: no two requests get the same token. <strong>Monotonic sequence</strong>: if request x completed before request y began, t<sub>x</sub> &lt; t<sub>y</sub>. One property is liveness. <strong>Availability</strong>: a node that requests a token and doesn't crash eventually gets one. AWS engineers have used TLA+ since 2011 to model-check designs including S3, DynamoDB and EBS. They found subtle bugs, such as a DynamoDB replication bug whose shortest error trace took 35 steps (Newcombe et al., CACM 2015). FoundationDB runs whole clusters in deterministic simulation with injected faults.`,
      section: "system-models",
    },
  ],

  // ------------------------------------------------------------------
  // CHEATSHEET
  // ------------------------------------------------------------------
  cheatsheet: [
    {
      title: "The six fates of an unanswered request",
      type: "table",
      headers: ["What happened", "Was the work done?", "What the client sees"],
      rows: [
        ["Request lost (packet dropped, cable unplugged)", "No", "Timeout"],
        ["Request queued (congested switch, overloaded receiver)", "Yes, late", "Timeout"],
        ["Remote node crashed", "No, if it crashed before processing it (a crash just after the side effect looks identical)", "Timeout"],
        ["Remote node paused (GC, VM migration)", "Yes, late", "Timeout"],
        ["Reply lost (e.g., misconfigured switch)", "Yes", "Timeout"],
        ["Reply delayed (network or the client's own machine overloaded)", "Yes", "Timeout, then a late reply"],
      ],
      note: `In four of the six, the work happened or will happen. A real crash can also strike after the side effect. So treat every timeout as <strong>outcome unknown</strong>. Retries need <a href="#/ch12/concepts/idempotence-via-operation-ids">idempotency</a> (Ch 12), meaning a repeated request does no extra harm.`,
    },
    {
      title: "What can go wrong over the network?",
      type: "list",
      items: [
        "Request lost",
        "Request delayed (arrives after the sender gave up)",
        "Request delivered, reply lost",
        "Reply delayed",
        "Duplicate delivery (a retry, or a resend by a higher layer)",
        "Reordering across connections or retries (TCP orders bytes only within one connection)",
        "Receiver alive but too busy, or paused, to respond",
        "Receiver crashed mid-processing",
        "TCP ACK (acknowledgment) received, but the application crashed before processing the bytes",
        "Partial or one-way partitions (A reaches B and B reaches C, but A can't reach C; or traffic works in only one direction)",
      ],
      note: "The sender can't tell these apart: all it observes is silence or a late answer.",
    },
    {
      title: "Fault signals you sometimes get",
      type: "table",
      headers: ["Signal", "What it tells you", "What it doesn't"],
      rows: [
        ["TCP RST (reset) / connection refused", "The machine is up but nothing listens on the port (the process died)", "Whether earlier requests were processed"],
        ["Crash-notification script (HBase does this)", "The process died while the OS kept running, so others can take over without waiting for a timeout", "It can't tell you anything if the whole machine died or is unreachable"],
        ["Switch link-down (management interface)", "A physical link failed", "Needs datacenter access. Useless over the internet, and useless if the machine lost power"],
        ["ICMP Destination Unreachable", "A router believes the host is unreachable", "Whether the router is right: routers can be wrong, or stay silent"],
        ["Ping or TCP connect succeeds", "The kernel and the network path work", "Whether the application is healthy (gray failure)"],
        ["Silence", "Something is wrong or slow, somewhere", "Which of the six fates happened. This is the most common case"],
      ],
    },
    {
      title: "Timeout too short vs too long",
      type: "table",
      headers: ["", "Too short", "Too long"],
      rows: [
        ["Detecting a real crash", "Fast", "Slow: requests hang or fail meanwhile"],
        ["False alarms", "Many during load spikes, GC pauses or batch jobs", "Few"],
        ["Side effects", "Duplicate actions (the 'dead' node finishes the job too), failover churn, cascading failure", "Long user-visible unavailability before failover"],
        ["Lesser evil when", "Recovery is cheap and idempotent (retry a read elsewhere)", "Recovery is expensive or risky (leader failover, re-replicating terabytes)"],
      ],
      note: "There is no correct value. Real networks have unbounded delay, so the 2d + r timeout doesn't exist. Measure, or adapt.",
    },
    {
      title: "Choosing and using timeouts: a decision guide",
      type: "list",
      items: [
        "Measure round-trip time (RTT) and heartbeat gaps over weeks and many machines, including peak load, GC and batch windows. Look at <a href=\"#/ch1/concepts/percentiles\">percentiles</a>, and set the timeout well above the tail you must tolerate",
        "Prefer adaptive detection: φ accrual (Cassandra, Akka), or TCP-style smoothed RTT + 4 × mean deviation",
        "Separate <strong>suspected</strong> from <strong>dead</strong> (hysteresis: don't flip state on one signal). Require several observers, or SWIM-style indirect probes through k other nodes, before declaring death",
        "Probe the application (a cheap real request, latency, error rate), not just ICMP ping or TCP connect",
        "Rate-limit automatic recovery: cap concurrent re-replication and failovers. Retry with exponential backoff and jitter, under a budget",
        "Pair every single-owner decision with fencing (tokens, epochs), so a node declared dead by mistake can't do damage",
        "Set client timeouts explicitly: OS defaults are far too long (Linux TCP retries an established connection for ~15 min)",
      ],
    },
    {
      title: "Where delay comes from (queues everywhere)",
      type: "table",
      headers: ["Queue", "Why packets or requests wait", "Typical trigger"],
      rows: [
        ["Sender's TCP send buffer", "Flow control and congestion avoidance cap the sending rate", "Slow receiver, congested path"],
        ["Switch output queue", "Several senders target one port, and a full queue drops packets", "Bursts, many-to-one traffic, noisy neighbors"],
        ["TCP retransmission", "A lost packet is resent only after a timeout. The app just sees delay", "Drops anywhere on the path"],
        ["Receiver's OS run queue", "All cores are busy, so the request waits for a CPU", "Load spikes, CPU-heavy neighbors"],
        ["Hypervisor", "The VM is descheduled for tens of ms while another VM runs, and incoming data is buffered", "Multi-tenant hosts (steal time)"],
        ["Application thread pool", "Workers busy or paused", "GC pauses, slow downstream calls"],
      ],
      note: "Latency rises sharply as utilization nears 100%, so timeouts misfire exactly when the system is busiest.",
    },
    {
      title: "Circuit vs packet switching",
      type: "table",
      headers: ["", "Circuit (telephone, ISDN)", "Packet (Ethernet/IP datacenter)"],
      rows: [
        ["Bandwidth", "Reserved per call along the whole route", "Shared dynamically, packet by packet"],
        ["Delay", "Bounded: no queueing", "Unbounded: packets queue at every hop"],
        ["Utilization", "Wasted while the reservation is idle", "High: idle capacity is used by others"],
        ["Fits", "Constant-rate streams (voice: 16 bits × 4,000 frames/s = 64 kbit/s)", "Bursty transfers that just want to finish fast"],
        ["Bounded latency possible?", "Built in", "Only with QoS (quality of service) plus admission control, or InfiniBand-style flow control. Not offered in multi-tenant clouds or the internet"],
      ],
      note: "Variable delay is the price of high utilization: a cost decision, not a law of nature.",
    },
    {
      title: "Which clock for which job",
      type: "table",
      headers: ["Clock", "Example APIs", "Can it jump?", "Comparable across nodes?", "Use for"],
      rows: [
        ["Time-of-day (wall clock)", "<code>CLOCK_REALTIME</code>, <code>System.currentTimeMillis()</code>", "Yes (NTP step, leap second, VM pause)", "Roughly (milliseconds to seconds of skew)", "Human-facing timestamps, log times, coarse expiry"],
        ["Monotonic", "<code>CLOCK_MONOTONIC</code>, <code>System.nanoTime()</code>, Go's monotonic reading in <code>time.Time</code>", "No (NTP can only adjust its rate, by up to 0.05%)", "No: the absolute value is meaningless", "Timeouts, durations, latency, local lease countdowns"],
        ["Logical (Lamport, version vectors)", "Counters carried on messages", "n/a", "Order only (a hybrid logical clock, HLC, also stays close to wall time)", "Causality and ordering (Ch 5, Ch 9)"],
        ["TrueTime interval", "<code>TT.now()</code> = [earliest, latest]", "n/a (the interval widens between syncs)", "Yes, with explicit ±ε", "External consistency via commit wait"],
      ],
      note: "Linux <code>CLOCK_MONOTONIC</code> stops while the system is suspended; <code>CLOCK_BOOTTIME</code> keeps counting.",
    },
    {
      title: "Why you can't trust clocks",
      type: "list",
      items: [
        "Quartz drifts, more with temperature. Google assumes 200 ppm: about 6 ms per 30 s, or about 17 s per day without a resync (the book's figures)",
        "NTP over the internet: about 35 ms at best in one experiment, with spikes near 1 s",
        "NTP can step the clock backward or forward, or refuse to sync when it is too far off",
        "A node firewalled off from NTP drifts silently. Nothing crashes",
        "Leap seconds repeat or stall a second. They are being phased out by 2035. Smearing hides them, but don't mix smeared and unsmeared servers",
        "Virtualization: a paused VM sees its clock jump forward when it resumes",
        "Client devices may have deliberately wrong clocks: never trust them for anything important",
        "Time-of-day clock ≠ monotonic clock: use monotonic for durations",
        "A reading with microsecond digits can be off by tens of milliseconds: it is an interval, not a point",
      ],
    },
    {
      title: "Last-write-wins on physical timestamps: three failure modes",
      type: "table",
      headers: ["Problem", "What happens", "Fix"],
      rows: [
        ["Lagging clock", "Writes from a node with a slow clock lose to earlier writes from a node with a fast clock, until the skew has elapsed. They are acknowledged, then silently discarded", "Monitor offsets and evict drifting nodes. Use HLC (hybrid logical clocks) for causally dependent writes. Avoid LWW (last-write-wins) for data that must not be lost"],
        ["Sequential vs concurrent", "LWW can't tell writes in quick succession from truly concurrent ones", "Version vectors with siblings, an app-level merge (Ch 5), or CRDTs (conflict-free replicated data types)"],
        ["Equal timestamps", "Two nodes can generate the same timestamp (especially at ms resolution)", "A tiebreaker (node ID, random number), which may itself violate causality"],
      ],
        note: "Client-generated timestamps don't help. The book's example: 3 ms of skew is enough to lose an increment that depended on the earlier write. Node 1 stamps the earlier write 42.004, and node 3 stamps the later one 42.003. Cassandra still resolves conflicts per cell this way.",
    },
    {
      title: "TrueTime and commit wait",
      type: "note",
      body: `<p><span class="formula">s = TT.now().latest → wait until TT.now().earliest &gt; s → make the commit visible</span></p>
<ul>
<li>The wait is about 2ε (ε is roughly 1 to 7 ms in the 2012 paper), overlapped with Paxos replication.</li>
<li>Guarantee: if T2 starts after T1 is visible, s<sub>2</sub> &gt; s<sub>1</sub>. This is external consistency (strict serializability).</li>
<li>Applies to read-write transactions. Read-only transactions read a snapshot at a timestamp, without commit wait.</li>
<li>Rests on GPS and atomic-clock time masters in each datacenter, plus an assumed drift bound. If a clock's real error exceeds ε, ordering breaks, so bad clocks are evicted.</li>
<li>Alternative with hybrid logical clocks (HLC), in CockroachDB and YugabyteDB: a configured max offset (500 ms default in CockroachDB) plus uncertainty restarts. No special hardware and no commit wait.</li>
</ul>`,
    },
    {
      title: "Sources of process pauses",
      type: "table",
      headers: ["Cause", "Why it's surprising", "Mitigation"],
      rows: [
        ["Stop-the-world GC", "Even 'concurrent' collectors (e.g., HotSpot's CMS) stop the world sometimes. Old collectors on big heaps can pause for minutes", "Low-pause GC (ZGC, Shenandoah), heap tuning, drain the node before a planned GC"],
        ["VM suspend / live migration", "Invisible to the guest. Its clock just jumps", "Design for it, and use fencing"],
        ["Hypervisor steal time", "Other tenants' VMs get the CPU", "Dedicated hosts; monitor steal time"],
        ["Synchronous or network-disk I/O", "Hides in class loading, page faults and logging. On EBS-like volumes, disk latency is network latency", "Async I/O, preload, keep the hot path off the disk"],
        ["Swapping / paging", "Memory pressure turns memory access into disk I/O (thrashing)", "Disable swap, and prefer an OOM (out-of-memory) kill and restart"],
        ["SIGSTOP / laptop lid closed", "An operator's Ctrl-Z or a suspended device freezes the process until SIGCONT or wake-up", "Fencing; never assume a client device stays awake"],
      ],
      note: "Mitigations shrink pauses; only fencing makes a protocol safe against them.",
    },
    {
      title: "Leases done right",
      type: "list",
      items: [
        "A lease is a lock with a timeout: it frees itself if the holder dies",
        "Never pass an absolute wall-clock expiry time between machines",
        "Holder: read the monotonic clock <strong>before</strong> sending the acquire or renew request. Treat the lease as valid until start + duration − margin",
        "Grantor: count from the grant, on its own monotonic clock. Re-grant only after duration + margin",
        "Needs only a bound on relative clock rates (Chubby's client lease timeout works this way), not synchronized clocks",
        "Still unsafe against a pause between \"lease valid?\" and the action. Pair every lease with a fencing token that the resource checks",
      ],
    },
    {
      title: "Fencing tokens to prevent stale-leader writes",
      type: "list",
      items: [
        "The lock service issues a token that increases with every grant",
        "The holder attaches its token to every write",
        "The resource remembers the highest token seen. It rejects lower ones and accepts equal ones (<code>WHERE fence &lt;= :token</code>)",
        "The resource must check the token atomically with the write (conditional update / compare-and-set)",
        "An old (paused) holder waking up can't corrupt state. A zombie write that lands before the new holder's first token-bearing request is accepted, then superseded",
        "Side effects that can't check tokens (emails, third-party charges) need idempotency instead",
        "Protects against mistaken nodes, not malicious ones (Byzantine)",
        "ZooKeeper zxid/cversion, etcd revisions, Chubby sequencers, Kafka epochs and Raft terms all work this way",
      ],
    },
    {
      title: "Efficiency lock vs correctness lock",
      type: "table",
      headers: ["", "Efficiency lock", "Correctness lock"],
      rows: [
        ["Purpose", "Avoid doing the same work twice", "Prevent corruption from concurrent writers"],
        ["If two holders overlap", "Some wasted work or a duplicate notification", "Lost updates, corrupted files, double charges"],
        ["Good enough", "A single Redis <code>SET NX PX</code> lease", "Consensus-backed lock (ZooKeeper, etcd) plus fencing at the resource, or idempotent processing"],
        ["Example", "Two workers occasionally re-render the same thumbnail", "Two workers append to the same ledger or file"],
      ],
      note: "A longer TTL only shrinks the window; it never closes it.",
    },
    {
      title: "Majority quorum math",
      type: "table",
      headers: ["Voting members n", "Majority q = ⌊n/2⌋ + 1", "Failures tolerated f", "Comment"],
      rows: [
        ["1", "1", "0", "No fault tolerance"],
        ["2", "2", "0", "Worse than 1: either failure stops it"],
        ["3", "2", "1", "Smallest useful cluster"],
        ["4", "3", "1", "No better than 3; a 2|2 split stops everyone"],
        ["5", "3", "2", "Common production size (etcd, ZooKeeper)"],
        ["6", "4", "2", "No better than 5, and slower writes"],
        ["7", "4", "3", "Rarely worth the extra write latency"],
      ],
      note: "Count q over all configured voters, never over reachable nodes. Any two majorities overlap, so only one side of a partition can decide. Spread voters over 3 sites (for example, 2 + 2 + 1). With 2 sites, the majority site is a single point of failure. Scale reads with non-voting members (ZooKeeper observers, etcd learners).",
    },
    {
      title: "Fault models and what you get",
      type: "table",
      headers: ["", "Crash-stop", "Crash-recovery", "Byzantine"],
      rows: [
        ["Assumption", "Failed nodes never recover", "Nodes may crash and come back. Stable storage survives, memory doesn't", "Nodes may lie, be compromised or disobey the protocol"],
        ["Nodes to tolerate f faults", "2f + 1 (with majorities)", "2f + 1 (with majorities)", "3f + 1 (most protocols)"],
        ["Used by", "A simplifying abstraction; real nodes usually restart", "Raft, Paxos, ZooKeeper, etcd (with partial synchrony)", "PBFT-style protocols, permissioned blockchains; Bitcoin uses proof-of-work instead"],
      ],
      note: "Crash-recovery's weak spot: disks that corrupt or forget data (amnesia) break quorum-overlap arguments.",
    },
    {
      title: "Timing models",
      type: "table",
      headers: ["Model", "Assumes", "Realistic?"],
      rows: [
        ["Synchronous", "Known upper bounds on network delay, process pauses and clock error", "No: queueing and GC make delays unbounded"],
        ["Partially synchronous", "Bounds hold most of the time but are sometimes exceeded by arbitrary amounts", "Yes: the usual choice (Raft, Paxos, Zab)"],
        ["Asynchronous", "No timing assumptions at all: no clocks, no timeouts", "Very restrictive. Deterministic consensus can't guarantee termination (FLP, Ch 9)"],
      ],
      note: "Design rule: safety must hold even under asynchrony; use timing assumptions only for liveness. A synchronous model is not the same thing as a synchronous (circuit) network.",
    },
    {
      title: "Safety vs liveness",
      type: "table",
      headers: ["Property", "Examples"],
      rows: [
        ["<strong>Safety</strong>: nothing bad happens", "Token uniqueness, no two leaders in one term, no read of a value that was never written"],
        ["<strong>Liveness</strong>: something good eventually happens", "A requester eventually gets a token, eventual consistency, writes eventually acknowledged"],
      ],
      note: "Safety violations can be pinned to a moment and can't be undone. Liveness can always still be satisfied later. You need safety always, and liveness only when the network behaves.",
    },
    {
      title: "Three famous impossibility-style results: don't mix them up",
      type: "table",
      headers: ["Problem", "Setting", "What can't be done", "Chapter"],
      rows: [
        ["Two Generals", "Lossy messages, honest parties", "Guarantee that both sides know they agree, with any finite number of messages", "Ch 8 (unreliable networks)"],
        ["Byzantine Generals", "Messages delivered, some parties lie", "Agreement with n ≤ 3f nodes using unsigned messages (needs n ≥ 3f + 1)", "Ch 8 (Byzantine faults)"],
        ["FLP", "Asynchronous model, one process may crash", "A deterministic consensus algorithm that always terminates", "Ch 9"],
      ],
      note: "Practical systems escape FLP with timeouts (partial synchrony) or randomization. They escape the Two Generals problem with retries plus idempotency.",
    },
    {
      title: "Failure toolbox: symptom to tool",
      type: "table",
      headers: ["Symptom", "Tool", "Where"],
      rows: [
        ["Request timed out: did it happen?", "Idempotency keys / request IDs, status query, reconciliation", "Ch&nbsp;8, Ch&nbsp;12"],
        ["Is that node dead or just slow?", "Measured or adaptive timeouts (φ accrual), indirect probes, hysteresis", "Ch 8"],
        ["Healthy to the detector, broken for users", "Request-level health signals, several observers (gray failure)", "Ch 8"],
        ["Two nodes both think they're leader", "Majority quorum for the decision", "Ch&nbsp;8, Ch&nbsp;9"],
        ["Zombie leaseholder writes after expiry", "Fencing tokens / epochs checked by the resource", "Ch 8"],
        ["LWW (last-write-wins) silently drops writes", "Version vectors, CRDTs, conditional writes, HLC", "Ch&nbsp;5, Ch&nbsp;8"],
        ["Need real-time order across datacenters", "TrueTime + commit wait, or HLC with a max offset and uncertainty restarts", "Ch&nbsp;8, Ch&nbsp;9"],
        ["Corrupted packets or data", "End-to-end checksums, input validation", "Ch&nbsp;8, Ch&nbsp;12"],
        ["Participants may lie", "Byzantine fault-tolerant (BFT) protocols (n ≥ 3f + 1)", "Ch 8"],
      ],
    },
    {
      title: "Numbers worth remembering",
      type: "list",
      items: [
        "Majority q = ⌊n/2⌋ + 1. Crash tolerance needs n = 2f + 1 (3 nodes → 1 failure, 5 → 2)",
        "BFT: n ≥ 3f + 1 (4 nodes tolerate 1 liar)",
        "Quartz drift at 200 ppm: ~6 ms per 30 s, ~17 s per day",
        "NTP over the internet: ≥ ~35 ms error, spikes near 1 s (one experiment)",
        "Monotonic clock slew: at most 0.05%",
        "Spanner ε ≈ 1 to 7 ms (2012 paper); commit wait ≈ 2ε",
        "CockroachDB default max clock offset: 500 ms",
        "MiFID II clocks for high-frequency trading (HFT): within 100 µs of UTC",
        "Linux TCP gives up on an established connection after ~15 min by default (<code>tcp_retries2 = 15</code>, ~924.6 s)",
        "Cassandra <code>phi_convict_threshold</code> default 8 (φ = 8 ≈ a 10<sup>−8</sup> chance under the model)",
        "ISDN circuit: 16 bits per frame × 4,000 frames/s = 64 kbit/s, bounded delay",
        "GitHub 2018: 43 s of lost connectivity → 24 h 11 min of degraded service",
        "Leap seconds: in effect ended by or before 2035 (CGPM 2022 lets UT1 − UTC exceed 1 s)",
      ],
    },
  ],

  // ------------------------------------------------------------------
  // INTERVIEW (grouped by deep-dive section)
  // ------------------------------------------------------------------
  interview: [
    // --- partial-failure ---
    {
      id: "q-gray-failure-health-checks",
      q: "Health checks say every backend is healthy, yet users' requests to one of them keep timing out. What is going on, and how would you design health checking to catch it?",
      diff: "medium",
      section: "partial-failure",
      a: `<p><strong>This is a gray failure</strong> (Huang et al., HotOS 2017). The backend is degraded, not dead. The failure detector and the users watch it from different places. The health check and real traffic take different paths through the backend, so they disagree. Typical culprits:</p>
<ul>
<li>The <code>/health</code> handler returns 200 from a code path that never touches the slow disk, the exhausted connection pool or the broken downstream dependency that real requests need.</li>
<li>A network card (NIC) or switch port drops a small fraction of packets. A tiny health probe usually gets through. Large or numerous real requests hit retransmissions and time out.</li>
<li>The backend fails only for some clients, such as one rack, one network path or one tenant's data. The load balancer probes from a vantage point that works.</li>
</ul>
<p><strong>Design health checking around what users experience:</strong></p>
<ul>
<li><strong>Passive checks from real traffic.</strong> Track each backend's error rate and latency percentiles as callers see them and eject outliers. Envoy's outlier detection, for example, ejects hosts after consecutive errors or when their success rate falls well below their peers'.</li>
<li><strong>Active checks that exercise the real work.</strong> Send a cheap request through the same code path. An ICMP ping or a TCP connect proves only that the kernel answers.</li>
<li><strong>Several observers.</strong> Probe from more than one place, or require agreement before ejecting, so one observer's bad link can't condemn a healthy backend.</li>
<li><strong>Cap the blast radius.</strong> Limit the share of backends that can be ejected at once. Also fail open: if every backend looks unhealthy, the checker or a shared dependency is the likelier culprit, so keep routing to all of them. AWS's Application Load Balancer behaves this way when every target in a group is unhealthy. The Amazon Builders' Library article "Implementing health checks" discusses the trade-off.</li>
<li><strong>Client-side defenses</strong> for what slips through. Use per-request timeouts, retry idempotent requests on a <em>different</em> backend, and keep a retry budget (a cap on how many retries you allow).</li>
</ul>
<p><strong>The trap in the other direction:</strong> a "deep" health check fails whenever a shared database is slow. Then <em>every</em> backend fails the check at once. If the load balancer removes them all, a partial problem becomes a total outage. Use deep checks to alert and inform ejection decisions, but cap how many backends you remove.</p>`,
      followups: [
        "Why can a health check that tests the database cause a complete outage?",
        "How would you detect a backend that is slow only for clients in one rack?",
        "Should an overloaded backend report itself as unhealthy? What happens if all of them do?",
      ],
      pitfalls: [
        "Treating a successful ping or TCP connect as proof the service is healthy",
        "Deep health checks on a shared dependency with no fail-open behavior",
        "Ejecting backends with no cap on how many can be removed at once",
      ],
    },

    // --- unreliable-networks ---
    {
      id: "q01",
      q: "Why can't you distinguish a slow node from a dead node?",
      diff: "medium",
      section: "unreliable-networks",
      a: `<p><strong>Because the only evidence is messages, and silence fits many different realities.</strong> When a request gets no reply, any of six things may have happened:</p>
<ul>
<li><strong>Request lost</strong> (dropped packet, unplugged cable): the work didn't happen.</li>
<li><strong>Request queued</strong> in a congested switch or an overloaded receiver: it will be processed late.</li>
<li><strong>Node crashed</strong>: the work didn't happen, or happened just before the crash.</li>
<li><strong>Node paused</strong> (stop-the-world GC, VM migration): it will process the request when it resumes.</li>
<li><strong>Reply lost</strong>: the work happened.</li>
<li><strong>Reply delayed</strong>: the work happened; the answer arrives after you gave up.</li>
</ul>
<p>In most of these cases the work may well have been done. So "no reply" must mean <strong>outcome unknown</strong>, not "failed". And "slow" is common, not exotic. Packet networks and shared machines queue everything, delays grow exactly when load grows, and GC pauses and noisy neighbors add seconds at random.</p>
<p>Some partial signals exist, but none settles it. A TCP RST (reset) says no process is listening on the port. A crash-notification script can announce a dead process, and HBase does this. A switch can report a link down. A successful ping or TCP connect only shows that the kernel and network path work. The application can still be unhealthy, as in a gray failure.</p>
<p>So systems fall back on <strong>timeouts</strong> and treat the verdict as a suspicion. Every consequential decision, such as who is leader or who holds a lock, goes through a majority vote with fencing. Then a wrong suspicion can't do damage.</p>`,
      followups: [
        "How would you choose the timeout?",
        "What is a φ accrual failure detector?",
        "Why might declaring a node dead too early make an outage worse?",
      ],
      pitfalls: [
        "Using ICMP ping as a liveness check",
        "Assuming a timeout means the request wasn't processed",
        "Saying TCP guarantees delivery (it guarantees ordering and deduplication within a live connection, not delivery or timing)",
      ],
    },
    {
      id: "q-timeout-payment-retry",
      q: "A checkout service calls a payment provider and the call times out. What should the checkout service do?",
      diff: "medium",
      section: "unreliable-networks",
      a: `<p><strong>Treat the outcome as unknown.</strong> The request may have been lost, or it may still be queued. The provider may be paused. Or it may have charged the card and lost the reply. In several of these cases the customer <em>was</em> charged, so both obvious reactions are wrong. Showing "payment failed" is wrong, because the customer may be charged anyway and then pay again. Blindly retrying a non-idempotent call is wrong too, because it can charge a second time.</p>
<p><strong>What to do:</strong></p>
<ul>
<li><strong>Make retries safe with an idempotency key</strong>, a unique ID that lets the provider recognize a repeated request. Generate it once per payment intent (not per attempt), store it with the order, and send it on every attempt. The provider deduplicates, so a retry returns the original result. Stripe's <code>Idempotency-Key</code> header works this way.</li>
<li><strong>Or ask before retrying.</strong> If the provider supports it, look the payment up by a client-generated reference and retry only if it doesn't exist.</li>
<li><strong>Retry carefully.</strong> Use exponential backoff with jitter to vary the wait randomly. Set a retry budget to limit retries, and add a circuit breaker so a struggling provider isn't hammered by every checkout at once.</li>
<li><strong>Be honest and reconcile.</strong> Mark the order "payment pending" and show the user "processing". Settle it asynchronously via webhooks or polling. A reconciliation job compares your orders with the provider's records.</li>
<li><strong>Pick the timeout from data</strong>, meaning the provider's latency distribution and SLA. A timeout that is too short manufactures unknown outcomes.</li>
</ul>
<p>The principle underneath is the <a href="#/ch12/concepts/end-to-end-argument">end-to-end argument</a> (Chapter 12): deduplication has to happen at the final recipient. TCP's retransmission and deduplication work only within one connection, and a TCP acknowledgment says nothing about whether the provider processed the charge.</p>`,
      followups: [
        "How long must the provider remember idempotency keys, and what if a retry arrives after that?",
        "What if the provider doesn't support idempotency keys?",
        "How would you pick the timeout value?",
      ],
      pitfalls: [
        "Retrying immediately in a tight loop",
        "Treating a timeout as a decline and showing 'payment failed' (the customer may have been charged)",
        "Relying on TCP to guarantee the request was processed exactly once",
      ],
    },
    {
      id: "q-two-generals",
      q: "Explain the Two Generals problem. What does it imply for a client that needs to know whether its request was processed, and how do real systems cope?",
      diff: "medium",
      section: "unreliable-networks",
      a: `<p><strong>Setup:</strong> two generals on opposite hills must attack at the same time or lose. They communicate by messengers who cross enemy territory and may be captured. Nobody lies. Messages can only be lost.</p>
<p><strong>Why no protocol works:</strong> suppose some protocol with a finite number of messages guaranteed that both generals know they agree. Look at its last message. It may be lost, and its sender can't tell. So the sender must behave the same whether or not it arrived, which means the protocol must also work without it. Remove that message and repeat. Eventually no messages remain, and that's a contradiction. Every extra acknowledgment just creates a new unconfirmed last message.</p>
<p><strong>Implication for a client:</strong> if a request or its reply can be lost, no amount of acknowledging gives both sides certainty about the outcome. The client can only ask again.</p>
<p><strong>How real systems cope:</strong></p>
<ul>
<li><strong>At-least-once retries plus idempotency.</strong> The server deduplicates by request ID, so retrying until a reply arrives gives effectively-once results (<a href="#/ch11/concepts/exactly-once-semantics">Chapter 11</a>, <a href="#/ch12/concepts/idempotence-via-operation-ids">Chapter 12</a>).</li>
<li><strong>Durable intent and reconciliation.</strong> Record "pending" on both sides and settle later through status queries or webhooks.</li>
<li><strong>Bounded waiting.</strong> Use timeouts, and accept practical certainty rather than absolute certainty ("the reply arrived, good enough").</li>
</ul>
<p>Atomic commitment doesn't escape the problem. <a href="#/ch9/concepts/two-phase-commit">Two-phase commit</a> (Chapter 9) can block a participant indefinitely when the coordinator's decision doesn't arrive.</p>
<p>Two Generals is about <em>lossy channels</em> with honest parties. The <strong>Byzantine Generals</strong> problem is about <em>lying parties</em> whose messages are delivered, and it needs n ≥ 3f + 1. <strong>FLP</strong> is about <em>asynchrony plus crashes</em> (<a href="#/ch9/concepts/flp-impossibility">Chapter 9</a>).</p>`,
      followups: [
        "Does exactly-once delivery exist? What do systems that advertise it actually provide?",
        "How is this different from the Byzantine Generals problem?",
        "Why doesn't two-phase commit solve it?",
      ],
      pitfalls: [
        "Adding a third or fourth acknowledgment 'to be sure'",
        "Confusing it with the Byzantine Generals problem (nobody lies here)",
        "Claiming TCP or a message broker guarantees exactly-once processing end to end",
      ],
    },

    // --- timeouts-and-delays ---
    {
      id: "q-design-failure-detector",
      q: "You run a 500-node storage cluster. Design how nodes detect that a peer has failed. How do you choose timeouts, and how do you keep failure detection from making outages worse?",
      diff: "hard",
      section: "timeouts-and-delays",
      a: `<p><strong>Start with the limitation.</strong> A node can't distinguish a dead peer from a slow one or from a broken link, so failure detection is always a probabilistic guess. The design goal is to guess well and, above all, to make wrong guesses cheap.</p>
<p><strong>1. Mechanism.</strong> All-to-all heartbeats among 500 nodes mean about 250,000 sender-receiver pairs per interval. On top of that, every node's own network trouble becomes false accusations. Use <strong>SWIM-style gossip membership</strong> instead. Each period, a node probes one random peer. If no ack arrives, it asks k other nodes to probe the suspect <em>indirectly</em>, which filters out problems on the observer's own link.</p>
<p>Membership changes spread by piggybacking on the probes. HashiCorp's memberlist (used by Consul and Serf) implements SWIM with its Lifeguard refinements. Probes should exercise the application with a cheap real request, not just an ICMP ping or a TCP connect.</p>
<p><strong>2. Timeouts from data.</strong> Measure how round-trip times (RTTs) and gaps between heartbeats are spread out over weeks and across many machines. Include peak traffic, GC pauses and nightly batch jobs. Set the timeout well above the long delays at the tail of the distribution. Better still, adapt: a <strong>φ accrual detector</strong> (Cassandra, Akka) learns the gap distribution and raises suspicion continuously. It can tolerate a jittery network without being sluggish on a quiet one.</p>
<p><strong>3. Suspected is not dead.</strong> Add hysteresis, so one bad signal doesn't flip a node to dead. A suspected node gets a grace period to refute the rumor. In SWIM's suspicion mechanism, the node bumps its incarnation number to override stale reports about itself. Declaring death requires several observers to agree.</p>
<p><strong>4. Damage control.</strong> The real danger is the reaction, not the detection. Re-replicating a dead node's data or moving its leaderships is expensive, and doing it for many nodes at once can melt the cluster. AWS EBS's 2011 re-mirroring storm is the canonical example. So:</p>
<ul>
<li>Rate-limit automated recovery and cap concurrent re-replication.</li>
<li>Delay re-replication for nodes that may come back (Elasticsearch, for example, waits a minute by default before reallocating a departed node's shards).</li>
<li>Retry with exponential backoff and jitter.</li>
<li>Add a circuit breaker on the detector itself. If 30% of nodes look dead at once, the network or the detector is the likelier culprit. Pause automatic action and page a human.</li>
</ul>
<p><strong>5. Make false positives harmless.</strong> Anything that needs a single owner, such as a partition leader or a lock holder, is decided by a quorum and enforced with <strong>fencing tokens or epochs</strong>. Then a node that was wrongly declared dead but keeps working can't corrupt data.</p>
<p><strong>6. Gray failures.</strong> A node that answers heartbeats but serves real requests slowly passes everything above. Use the per-node latency percentiles and error rates callers see to decide where to route traffic and which nodes to eject. Envoy's outlier detection does this.</p>`,
      followups: [
        "How would you handle a node that answers heartbeats but serves real requests very slowly (gray failure)?",
        "What happens if 30% of nodes are declared dead at once? How do you prevent a cascade?",
        "How does SWIM's indirect probing reduce false positives compared with all-to-all heartbeats?",
      ],
      pitfalls: [
        "Picking a small fixed timeout (e.g., 100 ms) 'for fast failover' without measuring tail latency under load",
        "Treating ICMP ping or a successful TCP connect as proof that the service is healthy",
        "Triggering re-replication or failover immediately on first suspicion, with no rate limits",
      ],
    },

    // --- two-clocks ---
    {
      id: "q04",
      q: "What is the difference between monotonic and time-of-day clocks?",
      diff: "easy",
      section: "two-clocks",
      a: `<p>They answer different questions.</p>
<ul>
<li><strong>Time-of-day clock</strong> (Linux <code>CLOCK_REALTIME</code>, Java <code>System.currentTimeMillis()</code>) answers "what time is it?" It counts seconds since the Unix epoch, ignoring leap seconds, and NTP keeps it synchronized. It can <strong>jump</strong>. NTP steps it backward or forward when it is far off, a leap second may repeat a second, and a resumed VM jumps forward. Readings from two machines are comparable only to the accuracy of synchronization, which is milliseconds at best with NTP.</li>
<li><strong>Monotonic clock</strong> (<code>CLOCK_MONOTONIC</code>, <code>System.nanoTime()</code>) answers "how much time passed?" It never goes backward. NTP may <strong>slew</strong> its rate, speeding it up or slowing it down by up to 0.05%, but it never steps it. Its absolute value, often time since boot, is meaningless, so comparing readings from two machines is nonsense. On Linux it stops during system suspend. <code>CLOCK_BOOTTIME</code> doesn't.</li>
</ul>
<p><strong>Rule:</strong> use the monotonic clock for durations, timeouts and latencies. Use the wall clock for timestamps meant for humans or other machines, and keep its error in mind. Neither one safely orders events across nodes on its own.</p>
<p><strong>Why it matters:</strong> on January 1, 2017, Cloudflare's Go DNS service computed a duration from wall-clock readings across the leap second. The result was negative. The service passed it to <code>rand.Int63n</code> and panicked, so some DNS lookups failed. Go 1.9 then made <code>time.Now()</code> carry a monotonic reading, so <code>time.Since</code> is immune to wall-clock steps.</p>`,
      followups: [
        "How would you measure request latency in Java or Go correctly?",
        "What happens to wall-clock time during a leap second?",
        "Why can't you use the monotonic clock to timestamp events in a distributed log?",
      ],
      pitfalls: [
        "Comparing monotonic readings across machines",
        "Measuring timeouts with System.currentTimeMillis()",
      ],
    },

    // --- ordering-by-timestamps ---
    {
      id: "q02",
      q: "Give an example of why you shouldn't use wall-clock time for distributed ordering.",
      diff: "hard",
      section: "ordering-by-timestamps",
      a: `<p><strong>Last-write-wins (LWW) on wall-clock timestamps</strong> is the classic case. Cassandra still resolves conflicts this way, per cell, and Riak can be configured to. Here is what happens with just 3 ms of skew:</p>
<ol>
<li>Client A writes <code>x = 1</code> via node 1, whose clock reads 42.004 s.</li>
<li>The write replicates to node 3. Client B reads <code>x = 1</code> there and increments it, writing <code>x = 2</code>. Node 3's clock is 3 ms behind node 1's, so this later write is stamped 42.003 s.</li>
<li>Every replica applies LWW and keeps the larger timestamp, so it keeps <code>x = 1</code>. B's write was acknowledged and is now silently gone, even though it causally depended on A's write (B had read it first).</li>
</ol>
<p><strong>Three problems with LWW on physical time:</strong></p>
<ul>
<li>A node with a lagging clock can't overwrite values written by a node with a fast clock until the skew has elapsed. The result is arbitrary data loss, with no error.</li>
<li>It can't tell writes in quick succession from truly concurrent ones.</li>
<li>Two nodes can produce the same timestamp, especially at millisecond resolution. That needs a tiebreaker, and the tiebreaker can itself violate causality.</li>
</ul>
<p>Better NTP doesn't fix it. Synchronization error is limited by network delay, and causally related writes can be closer together than that. Client-side timestamps move the problem rather than remove it.</p>
<p><strong>Fixes:</strong></p>
<ul>
<li><strong>Logical clocks.</strong> <a href="#/ch9/concepts/lamport-timestamps">Lamport timestamps</a> (Ch 9) give an order consistent with causality but can't detect concurrency. <a href="#/ch5/concepts/concurrent-writes-version-vectors">Version vectors</a> and <a href="#/ch5/concepts/crdts">CRDTs</a> (Ch 5) detect and merge concurrent writes.</li>
<li><strong>Hybrid logical clocks</strong> (CockroachDB, YugabyteDB). Timestamps stay close to wall time, but a causally later write always gets a larger one. In the example, node 3 would have moved past 42.004 when it received A's write.</li>
<li><strong>TrueTime with commit wait</strong> (Spanner). Timestamp order matches real-time order.</li>
<li>Or avoid timestamp-based conflict resolution: a single leader per key, or conditional writes.</li>
</ul>`,
      followups: [
        "Why doesn't better NTP solve it?",
        "How does Spanner avoid this?",
        "Which logical clock can detect that two writes were concurrent?",
      ],
      pitfalls: [
        "Switching to client-side timestamps",
        "Assuming NTP keeps clocks within microseconds",
        "Saying Cassandra 'used to' use timestamps (it still does)",
      ],
    },
    {
      id: "q-lww-disappearing-writes",
      q: "Your multi-region key-value store resolves conflicts with last-write-wins using server timestamps. Users report that some updates 'didn't save', with no errors. How do you investigate and fix it?",
      diff: "medium",
      section: "ordering-by-timestamps",
      a: `<p><strong>Hypothesis: clock skew plus LWW.</strong> If one node's clock runs fast, its writes carry timestamps from the future. A later write, coordinated by a node with a slower clock, gets a smaller timestamp. That write is acknowledged and then discarded on every replica. Truly concurrent writes also lose one side by design. No error is ever raised, which matches "didn't save".</p>
<p><strong>Investigate:</strong></p>
<ul>
<li>Find a lost write and the value that beat it. Compare their timestamps with the order you see in request or client logs. If skew caused the loss, the write that lost happened later but has the smaller timestamp.</li>
<li>Check which node or region coordinated each write, and look at that node's NTP offset history. Look for a node firewalled off from NTP, a stepped clock, clock jumps after VM pauses, or a mix of smeared and non-smeared NTP sources.</li>
<li>Rule out the alternatives: two users writing concurrently (LWW's normal loss), client-supplied timestamps, and replication lag that only <em>looks</em> like loss.</li>
</ul>
<p><strong>Fix, depending on the data:</strong></p>
<ul>
<li><strong>Operationally:</strong> alert on clock offset per node and take nodes beyond a threshold out of service.</li>
<li><strong>For data where updates must not be lost:</strong> use conditional writes (compare-and-set on a version), or version vectors with siblings or an application-level merge (<a href="#/ch5/concepts/concurrent-writes-version-vectors">Ch 5</a>). <a href="#/ch5/concepts/crdts">CRDTs</a> work for counters and sets. Or route each key's writes through a single leader or home region.</li>
<li><strong>Hybrid logical clocks</strong> guarantee that a causally later write gets a larger timestamp, which fixes read-then-write sequences. They don't help with concurrent writes.</li>
</ul>
<p>Don't switch to client-side timestamps. Client clocks are worse. LWW remains fine for insert-only data with unique keys, for caches, and for data where losing one of two concurrent updates is acceptable.</p>`,
      followups: [
        "Why doesn't tighter NTP synchronization fully solve this?",
        "What is a hybrid logical clock and what does it fix?",
        "When is last-write-wins an acceptable choice?",
      ],
      pitfalls: [
        "Blaming replication lag alone",
        "Switching to client-side timestamps",
        "Assuming NTP keeps clocks within microseconds",
      ],
    },
    {
      id: "q-spanner-commit-wait",
      q: "How does Spanner use clocks to give externally consistent transactions, and what does it cost?",
      diff: "hard",
      section: "ordering-by-timestamps",
      a: `<p><strong>TrueTime</strong> replaces a single clock reading with an interval. <code>TT.now()</code> returns <code>[earliest, latest]</code>, which is guaranteed to contain the true time as long as the assumed drift bound holds. The interval's width is 2ε, where ε is the clock's uncertainty.</p>
<p>Google keeps that width small. Every datacenter has GPS receivers and atomic clocks ("time masters"), and a daemon on each machine polls them. The 2012 paper reports ε varying roughly between 1 and 7 ms, in a sawtooth between synchronizations.</p>
<p><strong>Commit wait:</strong></p>
<ol>
<li>A read-write transaction holds its locks (two-phase locking) and picks a commit timestamp s = <code>TT.now().latest</code>. That is no earlier than the true time.</li>
<li>It waits until <code>TT.now().earliest</code> &gt; s, so s is now certainly in the past, everywhere. This takes about 2ε and overlaps with Paxos replication of the commit.</li>
<li>Only then does it make the commit visible, by acknowledging the client and releasing the locks.</li>
</ol>
<p><strong>Why it works:</strong> suppose transaction T2 starts after T1's commit is visible. T2 reads <code>TT.now().latest</code> at a moment when the true time already exceeds s<sub>1</sub>, so s<sub>2</sub> &gt; s<sub>1</sub>. Timestamp order therefore matches real-time order. That is <strong>external consistency</strong>, also known as strict serializability. As a bonus, a read at a chosen timestamp sees a consistent snapshot across all shards and datacenters without taking locks.</p>
<p><strong>Costs:</strong></p>
<ul>
<li>About 2ε is added to every read-write commit. That is around 8 ms with the 2012 paper's typical ε of 4 ms, and up to about 14 ms at the top of the sawtooth. Read-only transactions don't commit-wait.</li>
<li>Special hardware and the operations to run it.</li>
<li>Correctness rests on the clock assumption. If a machine's real error exceeds ε, the ordering can break, so Spanner monitors clocks and evicts misbehaving machines.</li>
</ul>
<p><strong>Contrast:</strong> CockroachDB and YugabyteDB use hybrid logical clocks with a configured maximum offset (500 ms by default in CockroachDB). Instead of waiting on every commit, they restart reads that hit the uncertainty window. No special hardware is needed. But correctness depends on the max-offset assumption, and nodes shut down if they detect larger skew. They also don't promise Spanner's full real-time ordering for unrelated transactions.</p>`,
      followups: [
        "Why not do commit wait with plain NTP?",
        "What happens if a server's real clock error exceeds ε?",
        "How do read-only transactions choose a timestamp without locking?",
      ],
      pitfalls: [
        "Claiming atomic clocks make clocks perfectly synchronized",
        "Saying commit wait happens on every read",
        "Confusing TrueTime with logical clocks",
      ],
    },

    // --- process-pauses ---
    {
      id: "q07",
      q: "Explain process pauses and their impact on distributed systems.",
      diff: "hard",
      section: "process-pauses",
      a: `<p>A <strong>process pause</strong> is any stretch during which a thread stops executing without knowing it. Common causes:</p>
<ul>
<li><strong>Stop-the-world garbage collection.</strong> Older collectors can pause for seconds or even minutes on large heaps. Mostly-concurrent collectors still stop the world briefly.</li>
<li><strong>VM suspend and live migration</strong>, and hypervisor <strong>steal time</strong>, which is time when other tenants' VMs get the CPU.</li>
<li><strong>Synchronous disk I/O</strong> in unexpected places, such as a Java classloader lazily loading a class file, or logging. Network-attached disks such as EBS add to this, because there disk latency is network latency.</li>
<li><strong>Swapping</strong> under memory pressure, an operator's <code>SIGSTOP</code> (Ctrl-Z) followed later by <code>SIGCONT</code>, or a laptop lid closing.</li>
</ul>
<p><strong>Impact:</strong> the rest of the cluster keeps going. Peers time out, declare the node dead and give its lease or leadership to someone else. From the paused node's point of view, no time passes.</p>
<p>Say some code checks at 09:59:55 that its lease runs until 10:00:00. It can then freeze for 15 s and write at 10:00:10 with no lease, while the new holder writes too. The data ends up corrupted. The book notes HBase once had exactly this bug.</p>
<p><strong>Can pauses be eliminated?</strong> Hard real-time systems, such as airbags and flight control, bound response times with a real-time OS, documented worst-case execution times and restricted memory allocation. The cost is far too high for server software. Low-pause GCs (ZGC, Shenandoah) cut GC pauses to around a millisecond, and some trading systems drain a node before a planned GC. But VM migration, steal time and I/O stalls remain.</p>
<p><strong>So design for unbounded pauses.</strong> Never rely on "I still have plenty of lease time left". Make the resource enforce exclusivity with <strong>fencing tokens</strong> (or atomic conditional writes on a version). And make side effects idempotent.</p>`,
      followups: [
        "How do some trading systems limit GC impact?",
        "Why doesn't checking the lease right before writing fix it?",
        "What would it take to rule out pauses entirely?",
      ],
      pitfalls: [
        "Assuming a low-pause GC eliminates all pauses",
        "Relying on 'I still have plenty of lease time left' reasoning",
        "Thinking only garbage-collected languages pause (VMs, I/O and swapping pause C++ and Rust too)",
      ],
    },
    {
      id: "q-gc-pause-leader-timeline",
      q: "Your database leader freezes in a 40-second GC pause. Walk through what happens in the cluster during the pause and after it wakes up, and what makes the outcome safe or unsafe.",
      diff: "hard",
      section: "process-pauses",
      a: `<p><strong>During the pause (0 to 40 s):</strong></p>
<ul>
<li>Followers stop receiving heartbeats. After their election timeout (typically hundreds of milliseconds to a few seconds), one of them starts an election in a higher <strong>term</strong>, also called an epoch. It wins a majority, and the cluster has a new leader within seconds.</li>
<li>Clients of the old leader time out and retry, eventually reaching the new one through redirects or rediscovery.</li>
<li>Requests sitting in the old leader's socket buffers and queues are frozen along with it.</li>
</ul>
<p><strong>When it wakes up (40 s):</strong> its view of the world is 40 seconds stale, and from its perspective no time has passed. Before it learns anything new, it may try to replicate log entries, acknowledge writes or serve reads as leader.</p>
<p><strong>What makes it safe:</strong></p>
<ul>
<li><strong>Every leader action needs a majority, checked against the term.</strong> Followers reject messages carrying the stale term and tell the old leader about the newer one, so it steps down. It can't commit anything, because no majority will accept it.</li>
<li><strong>External resources check fencing tokens or epochs</strong>, so writes it makes outside the replicated log are rejected.</li>
<li><strong>Writes it accepted but hadn't replicated to a majority</strong> were never committed. They are discarded when it rejoins as a follower. Correct systems never told those clients the writes succeeded.</li>
</ul>
<p><strong>What makes it unsafe:</strong></p>
<ul>
<li><strong>Local reads on a time-based leader lease.</strong> Here the leader answers reads itself, without asking a majority, while its lease is valid. That is safe only if two things hold: the leader's clock actually measured the pause, and clock drift stays within the assumed bound. If its clock missed part of the pause or ran slow, it can answer new requests with stale data after the new leader has accepted writes.</li>
<li><strong>Time-based leases guarding external resources without fencing.</strong> The zombie leader's writes land.</li>
<li><strong>Unfenceable side effects</strong> (emails, payment API calls) started by the old leader happen twice.</li>
</ul>
<p><strong>Mitigations:</strong> low-pause GC, heap sizing, disabling swap and monitoring pause times make this rarer. Quorum checks, terms and fencing make it harmless when it happens anyway.</p>`,
      followups: [
        "How can a leader serve linearizable reads without contacting a majority, and what timing assumption does that add? (Ch 9)",
        "What changes if the paused process was a lock holder rather than a leader?",
      ],
      pitfalls: [
        "'The old leader will notice its lease expired and stop': it can't notice during the pause and may act before checking",
        "Believing the monotonic clock makes lease checks safe against a pause between the check and the action",
      ],
    },
    {
      id: "q-lease-without-synced-clocks",
      q: "A lock service grants 10-second leases. The holder and the lock server have unsynchronized wall clocks. How do you implement lease expiry correctly on both sides, and what can still go wrong?",
      diff: "hard",
      section: "process-pauses",
      a: `<p><strong>Don't ship an absolute expiry time.</strong> The naive design has the server reply "your lease expires at 12:00:10" and the client compare that with its own wall clock. Safety then depends on two machines' clocks agreeing, and it breaks as soon as NTP steps either clock or they drift apart.</p>
<p><strong>Use durations on monotonic clocks, and make each side conservative:</strong></p>
<ul>
<li><strong>Holder:</strong> read its monotonic clock <em>before</em> sending the acquire or renew request (t<sub>0</sub>), and treat the lease as valid until t<sub>0</sub> + 10 s − margin. The holder can't know how long the request and reply spent in flight. Counting from before the send guarantees that its view of the lease ends no later than the server's.</li>
<li><strong>Server:</strong> count from the moment it granted the lease, which is after t<sub>0</sub> in real time, using its own monotonic clock. Don't grant the lease to anyone else until 10 s + margin has passed.</li>
<li><strong>Margin:</strong> size it from a bound on how fast the two clocks can run relative to each other, plus some slack. If each clock may be off by 200 ppm (parts per million) in opposite directions, that is about 4 ms per 10 s. This is the only timing assumption: bounded relative clock rates, not synchronized time.</li>
</ul>
<p>The Chubby paper describes its client-side lease timeout this way, as a conservative approximation of the master's. Leader-lease optimizations in Raft-style systems rest on the same bounded-drift assumption.</p>
<p><strong>What can still go wrong:</strong></p>
<ul>
<li>The holder can be <strong>paused</strong> (GC, VM migration) between checking "still valid?" and acting. Its request can also sit in a network queue. Either delay can make the action land after expiry.</li>
<li>The drift bound can be violated, for example by VM clock jumps, a faulty oscillator, or a machine suspend that <code>CLOCK_MONOTONIC</code> doesn't count.</li>
<li>A renewal reply can get lost. The holder must stop at its own deadline even though the server may have extended the lease.</li>
</ul>
<p><strong>So:</strong> treat the lease as a liveness and efficiency mechanism, since it frees the lock when the holder dies. Get safety from <strong>fencing tokens</strong> checked by the resource.</p>`,
      followups: [
        "Why must the client start its timer before sending the request rather than when the reply arrives?",
        "What does a Raft leader lease for local reads assume, and what breaks if that assumption fails? (Ch 9)",
        "How would you add fencing to this design?",
      ],
      pitfalls: [
        "Passing an absolute wall-clock expiry time between machines",
        "Starting the client's countdown when the grant arrives (its view then expires later than the server's)",
        "Believing monotonic clocks make the lease safe against process pauses",
      ],
    },

    // --- truth-by-majority ---
    {
      id: "q06",
      q: "What does 'truth is defined by the majority' mean?",
      diff: "medium",
      section: "truth-by-majority",
      a: `<p>A node can't trust its own judgment of the situation, so the system never lets a single node decide what is true. A decision, such as who is leader, whether a write is committed or who holds a lock, counts only if a <strong>quorum</strong> agrees. A quorum is usually a strict majority of the configured voting members.</p>
<p><strong>Why a node can be wrong about itself:</strong></p>
<ul>
<li>A <strong>semi-disconnected</strong> node receives messages, but its outgoing ones are dropped. The others declare it dead while it feels perfectly healthy. Even if it notices that its messages go unacknowledged, it can't overturn the verdict.</li>
<li>A node frozen in a <strong>long GC pause</strong> is declared dead and replaced. When it resumes, it carries on as if nothing happened, still believing it is the leader.</li>
</ul>
<p><strong>Why majorities work:</strong> with n voting nodes, a majority is q = ⌊n/2⌋ + 1 of them. Any two majorities share at least one voter, so two conflicting decisions can't both gather a quorum. If the cluster splits, at most one side can act.</p>
<p>n = 2f + 1 nodes tolerate f failures: 3 nodes tolerate 1, and 5 tolerate 2. Even sizes add nothing. With 4 nodes you need 3 votes and still tolerate only 1 failure. A 2|2 split leaves nobody able to decide, which is safe but not live.</p>
<p><strong>Concretely, in Raft:</strong> a leader needs votes from a majority in its term. An entry is committed once a majority has stored it. A partitioned minority can neither elect a competing leader nor commit anything. An old leader stranded in the minority may still <em>believe</em> it leads, which is why the next tool is fencing.</p>
<p><strong>The limit:</strong> majorities handle crashed, slow, partitioned and confused nodes, as long as all of them are honest. They don't handle nodes that lie. That needs Byzantine fault tolerance and n ≥ 3f + 1.</p>`,
      followups: [
        "What happens in a 4-node cluster split 2|2?",
        "Why use three datacenters rather than two?",
        "Why must the majority be counted over all configured members rather than the reachable ones?",
      ],
      pitfalls: [
        "Letting the side with the old leader continue",
        "Even cluster sizes for 'tie-breaking'",
        "Claiming majority quorums protect against Byzantine nodes",
      ],
    },
    {
      id: "q-quorum-placement",
      q: "You run a 5-node etcd (or ZooKeeper) cluster that your services use for leader election. How should you place the nodes across two or three datacenters or availability zones, and what do clients on the minority side experience during a partition?",
      diff: "medium",
      section: "truth-by-majority",
      a: `<p><strong>Basics:</strong> 5 voters need q = 3 votes. Count them over all 5 configured members, never over whichever ones are currently reachable. Any two majorities overlap, so only one side of a partition can elect a leader or commit. 5 voters tolerate 2 failures. (Chapter 9's consensus questions cover why 3 or 5 rather than 4.)</p>
<p><strong>Two sites (3 + 2):</strong></p>
<ul>
<li>Lose or isolate the 2-node site: the 3-node side keeps its majority. Harmless.</li>
<li>Lose or isolate the 3-node site: 2 of 5 remain, so no writes, no elections and no linearizable reads until it returns.</li>
<li>With two sites, one of them always holds the majority and is a single point of failure for availability. Moving nodes around can't fix that. An even split such as 3 + 3 with six voters is worse, because losing the link between the sites leaves neither side a majority.</li>
</ul>
<p><strong>Three sites (2 + 2 + 1):</strong> losing any one site leaves at least 3 voters. The third site can be small, a single voter acting as tiebreaker. But if that voter lands in the commit quorum, its WAN round trip is added to writes, so put it where that latency is tolerable. Even sizes still don't help: 4 voters placed 2 + 1 + 1 lose their majority when the 2-node site fails.</p>
<p><strong>What minority-side clients see:</strong> writes and linearizable reads block or fail with timeouts, and elections can't complete. A leader stranded in the minority can't commit anything. Many Raft implementations make it step down once it stops hearing from a majority (etcd's check-quorum does this, for one).</p>
<p>Serving possibly stale local reads is a deliberate availability trade-off. etcd's version is called serializable reads, a name that has nothing to do with serializable isolation. ZooKeeper's default also reads from any server. See <a href="#/ch9/concepts/cap-theorem">CAP</a> in Chapter 9.</p>
<p><strong>Scaling reads:</strong> add non-voting members (ZooKeeper observers, etcd learners) rather than more voters. More voters would make every write wait for more acknowledgments.</p>`,
      followups: [
        "Could an operator force the minority side to continue? What's the risk?",
        "What does a quorum spanning sites cost on each write?",
        "Why not run 9 voting members for extra safety?",
      ],
      pitfalls: [
        "Splitting 3 + 3 (or 2 + 2) across two datacenters",
        "Computing the majority over the nodes that are currently reachable",
        "Assuming the side that still has the old leader keeps working",
      ],
    },

    // --- fencing-tokens ---
    {
      id: "q03",
      q: "What is a fencing token and why is it needed?",
      diff: "hard",
      section: "fencing-tokens",
      a: `<p>A <strong>fencing token</strong> is a number the lock service hands out with every lock or lease grant. It strictly increases from one grant to the next. The holder includes it with every write. The protected resource remembers the highest token it has seen and rejects any request carrying a <em>lower</em> one. An equal token is the current holder writing again, so it is accepted.</p>
<p><strong>Why it's needed:</strong> client 1 holds a lease with token 33 and freezes in a long GC pause. The lease expires, and client 2 acquires it with token 34 and writes. Client 1 wakes, still believing it holds the lease, and writes with 33.</p>
<p>Nobody else can stop that write. The lock service can't reach into client 1, and client 1 doesn't know it slept. Checking the lease right before writing doesn't help. The pause can fall between the check and the write, and network delay can do the same to a write already sent. Only the resource can reject it, and with tokens it does: having seen 34, it refuses 33.</p>
<p><strong>Requirements:</strong></p>
<ul>
<li>Tokens come from a linearizable, consensus-backed source, such as ZooKeeper's zxid or a znode's cversion, an etcd revision, or Chubby's sequencers. Kafka producer and controller epochs and Raft terms are the same idea.</li>
<li>The resource checks <strong>atomically with the write</strong>, for example <code>UPDATE ... WHERE id = :id AND fence &lt;= :token</code> or a compare-and-set on a version. A separate read, check and write reintroduces the race inside the storage.</li>
<li>For a read-modify-write, the new holder should present its token first, as a conditional "claim" write. Otherwise a zombie write that arrives before the new holder's first token-bearing request is accepted, and only then superseded.</li>
</ul>
<p><strong>Limits:</strong> fencing protects against nodes acting in error, not malicious ones. A liar can forge a token, and that is the Byzantine problem. It also works only for resources that check. Emails and third-party payment calls can't be fenced, so they need idempotency.</p>`,
      followups: [
        "What if the storage doesn't support tokens?",
        "Is a longer lease a fix?",
        "How do Kafka epochs relate?",
      ],
      pitfalls: [
        "Checking the lease right before the write is enough",
        "The lock service alone can enforce mutual exclusion on the resource",
        "Rejecting equal tokens (the current holder could then write only once)",
      ],
    },
    {
      id: "q-redis-lock-correctness",
      q: "A teammate implements 'only one worker processes job X' with a Redis lock (SET lock:X &lt;worker-id&gt; NX PX 30000) and then writes the job's output to a database. What can go wrong, and how would you make it safe?",
      diff: "hard",
      section: "fencing-tokens",
      a: `<p><strong>What can go wrong:</strong></p>
<ul>
<li><strong>The holder outlives its lock.</strong> Worker A acquires <code>lock:X</code> and starts. A GC pause, VM migration or I/O stall freezes it for 35 s, or its database write sits in a network queue. The key expires at 30 s, worker B acquires it, and both write output. A has no way to notice.</li>
<li><strong>Failover can lose the lock.</strong> Because Redis replication is asynchronous, the primary can acknowledge the <code>SET</code> and crash before replicating it. The promoted replica has no key, so a second worker can get the lock.</li>
<li><strong>Clock trouble on the Redis server.</strong> Expiry is time-based, so a server clock jump can expire keys early.</li>
</ul>
<p><strong>First ask what the lock is for.</strong> If it is an <strong>efficiency lock</strong> (a duplicate run only wastes work, such as re-rendering a thumbnail), the simple lease is fine. If it is a <strong>correctness lock</strong> (two writers corrupt data or double-charge), no lock on its own can ever be enough.</p>
<p><strong>Making it safe:</strong></p>
<ul>
<li><strong>Fencing tokens.</strong> Get a monotonically increasing token along with the lock, from a consensus-backed source: a ZooKeeper zxid or cversion, an etcd revision, or a counter in a linearizable store. Then make the database check the token atomically: <code>UPDATE jobs SET output = :out, fence = :token WHERE id = :x AND fence &lt;= :token</code>. Using <code>&lt;=</code> lets the current holder write repeatedly.</li>
<li><strong>Or idempotent processing.</strong> Use deterministic output keyed by job ID, upserts, and deduplication on a unique constraint. Then a duplicate run is harmless, and the lock becomes a mere optimization.</li>
</ul>
<p><strong>What doesn't fix it:</strong> a longer time to live (TTL) or a thread that renews the lock only makes the race less likely. The renewal thread can pause too. Even if the lock still contains your ID when you check, you can pause before you write.</p>
<p>Redlock acquires the lock on a majority of 5 independent Redis nodes. It targets the single-primary failover problem, but not the pause problem. It issues no fencing tokens, and it relies on timing assumptions. That was the core of the 2016 exchange between Martin Kleppmann ("How to do distributed locking") and Salvatore Sanfilippo ("Is Redlock safe?"). Whatever you think of the timing bounds, fencing at the resource is what makes correctness independent of them.</p>`,
      followups: [
        "Your sink is an object store: how could you fence writes there?",
        "Does running Redlock across 5 Redis nodes solve the pause problem? The failover problem?",
        "How do Kafka producer epochs implement the same idea?",
      ],
      pitfalls: [
        "Proposing a longer TTL or a background 'lock extender' thread as the fix",
        "Checking that the lock value still equals my ID right before writing (still a check-then-act race)",
        "Assuming the lock service's guarantee automatically extends to the downstream database",
      ],
    },

    // --- byzantine-faults ---
    {
      id: "q05",
      q: "What is a Byzantine fault, and do most systems handle them?",
      diff: "medium",
      section: "byzantine-faults",
      a: `<p>A <strong>Byzantine fault</strong> is a node behaving arbitrarily. It may send corrupted or contradictory messages to different peers, lie about its state, or act maliciously. That is different from merely crashing or running slowly. The name comes from Lamport, Shostak and Pease's Byzantine Generals Problem (1982), in which some generals are traitors.</p>
<p><strong>The cost of tolerating them:</strong> most BFT (Byzantine fault tolerant) protocols need more than two-thirds of nodes to be honest. That is n ≥ 3f + 1, so 4 nodes tolerate 1 liar, versus n ≥ 2f + 1 for crash faults. With unsigned messages, three generals can't tolerate a single traitor, because a loyal general can't tell which of the other two is lying.</p>
<p>Message cost is higher too. Classic PBFT uses O(n<sup>2</sup>) messages per decision, and newer protocols such as HotStuff bring that down to linear in the common case.</p>
<p><strong>Do most systems handle them? No</strong>, and for good reasons:</p>
<ul>
<li>Inside one organization's datacenter all nodes are trusted, and ground-level radiation rarely corrupts memory, so crash-recovery is the realistic model.</li>
<li>BFT doesn't protect against the failures you actually see. A bug present in every replica makes them all "lie" the same way. You'd need independently developed implementations, like the Space Shuttle's separate backup flight software. And an attacker who compromises one identical node can likely compromise them all. Authentication, access control, encryption and firewalls remain the main defense.</li>
<li>Untrusted web clients don't need BFT either. The server is the authority and validates every input.</li>
</ul>
<p><strong>Where BFT pays off:</strong> aerospace, where radiation can corrupt computation, and systems of mutually distrusting participants with no central authority. Bitcoin uses proof-of-work rather than PBFT. PBFT-style protocols appear in some permissioned and proof-of-stake systems, for example Tendermint, now CometBFT.</p>
<p><strong>Cheap defenses against "weak lying"</strong> are worth having everywhere. One is application-level checksums: a single corrupted bit in unchecksummed internal messages caused Amazon S3's 2008 outage. Another is input validation. A third is outlier rejection, as NTP clients do when they query several servers.</p>`,
      followups: [
        "Why do web apps not need BFT even though clients are untrusted?",
        "Where does BFT actually pay off?",
        "Why does tolerating f liars take 3f + 1 nodes rather than 2f + 1?",
      ],
      pitfalls: [
        "Claiming BFT protects against software bugs",
        "Saying 'blockchains use PBFT' as a blanket statement (Bitcoin uses proof-of-work; PBFT-style protocols appear in some permissioned and proof-of-stake systems)",
      ],
    },

    // --- system-models ---
    {
      id: "q08",
      q: "What's the difference between safety and liveness?",
      diff: "easy",
      section: "system-models",
      a: `<p><strong>Safety: nothing bad happens.</strong> If a safety property is violated, you can point to the moment it broke, and the damage can't be undone. Two clients being granted the same lock token is one example. Losing a committed write is another.</p>
<p><strong>Liveness: something good eventually happens.</strong> At any given moment it may not hold yet, for example while a request is still awaiting its response. But it can always still be satisfied later. Properties that contain "eventually" are liveness properties, and <strong>eventual consistency</strong> is one.</p>
<p><strong>Example, a fencing-token service:</strong> <em>uniqueness</em> means no two requests get the same token. <em>Monotonic sequence</em> means a request that completes before another begins gets a smaller token. Both are safety properties. <em>Availability</em> means a node that requests a token and doesn't crash eventually gets one. That is a liveness property.</p>
<p><strong>Why the split matters:</strong> distributed algorithms require safety <em>always</em>, in every situation the system model allows. That includes all nodes crashing or the network failing completely. Liveness is promised only under conditions, such as a majority of nodes being up and the network eventually behaving. The Raft paper says it outright: safety must not depend on timing, and timing affects only availability. So during a partition Raft may stall. That is a liveness problem, never a safety one.</p>
<p><strong>FLP, stated precisely</strong> (<a href="#/ch9/concepts/flp-impossibility">Chapter 9</a>): in the asynchronous model, no deterministic consensus algorithm can guarantee termination if even one process may crash. It doesn't say consensus is impossible in practice. Partial synchrony (timeouts) or randomization gets around it. That is exactly why practical algorithms confine their timing assumptions to the liveness side.</p>`,
      followups: [
        "Is 'eventual consistency' safety or liveness?",
        "Why do algorithms require safety unconditionally but liveness only under conditions?",
      ],
      pitfalls: [
        "Calling an algorithm that stalls during a partition 'unsafe'",
        "Stating FLP as 'consensus is impossible'",
      ],
    },
    {
      id: "q-system-models",
      q: "What system model do Raft and Paxos assume, and why not a synchronous model or a fully asynchronous one?",
      diff: "medium",
      section: "system-models",
      a: `<p>A system model has two axes: what you assume about <strong>timing</strong> and what you assume about <strong>how nodes fail</strong>. Raft and Paxos assume <strong>partial synchrony</strong> with <strong>crash-recovery</strong> nodes that don't lie.</p>
<p><strong>Timing:</strong></p>
<ul>
<li><strong>Synchronous</strong> means known bounds on delay, pauses and clock error. That would make life easy. With a maximum network delay d and a maximum request-handling time r, a timeout of 2d + r would be a perfect failure detector. But queueing, GC pauses and VM migration make real delays unbounded. An algorithm whose <em>correctness</em> rests on those bounds breaks the first time one is exceeded. A mutual-exclusion scheme that relies on lease timing alone is the classic example.</li>
<li><strong>Asynchronous</strong> means no timing assumptions: no clocks and no timeouts. It is safe to assume but too weak. FLP shows that no deterministic consensus algorithm can guarantee termination in it if even one node may crash.</li>
<li><strong>Partially synchronous</strong> means the bounds usually hold but are sometimes exceeded for an arbitrary time. Raft and Paxos keep <strong>safety</strong> (one leader per term, committed entries never lost or changed) even when timing is completely violated. They use timeouts only for <strong>liveness</strong>, such as electing a leader once the network calms down. A bad network can stall them, but it can't make them diverge.</li>
</ul>
<p><strong>Faults:</strong></p>
<ul>
<li><strong>Crash-recovery</strong>, not crash-stop, because real nodes restart. That is why a Raft node writes its current term, its vote and its log entries to stable storage before answering an RPC. A node that forgot its vote after a restart could vote twice in one term and help elect two leaders.</li>
<li>The model's weak spot is that assumption. A disk that loses or corrupts acknowledged data (<strong>amnesia</strong>) silently breaks the quorum-overlap argument. So implementations add checksums, and they prefer to halt for an operator rather than continue with damaged state.</li>
<li><strong>Not Byzantine.</strong> Nodes are assumed honest, which keeps the cost at 2f + 1 nodes instead of 3f + 1.</li>
</ul>
<p><strong>Using it in an interview:</strong> when you present a design, state the model in one line. For example: "partial synchrony, crash-recovery, no Byzantine nodes; safety never depends on clocks, timeouts only affect availability". Then show where each mechanism relies on it. Point out any place that quietly assumes synchrony. Leader-lease reads are one, because they depend on bounded clock drift.</p>`,
      followups: [
        "What could go wrong if a Raft node replied to a vote request before persisting its vote?",
        "Where does Redlock sit in this taxonomy, and why did that matter in the 2016 debate?",
        "Name a widely used optimization that reintroduces a timing assumption into a consensus system.",
      ],
      pitfalls: [
        "Saying Raft 'works in the asynchronous model' without separating safety (yes) from liveness (no)",
        "Assuming crash-stop and forgetting that restarted nodes must remember their promises",
        "Treating a timeout as proof of death inside the safety argument",
      ],
    },
  ],
});
