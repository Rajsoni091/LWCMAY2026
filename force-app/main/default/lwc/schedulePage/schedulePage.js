// schedulingPage.js
import { LightningElement, track } from 'lwc';
import { ShowToastEvent } from 'lightning/platformShowToastEvent';

// Apex methods
import getActiveTickets    from '@salesforce/apex/SchedulingPageController.getActiveTickets';
import getScheduledTickets from '@salesforce/apex/SchedulingPageController.getScheduledTickets';
import getRoutes           from '@salesforce/apex/SchedulingPageController.getRoutes';
import getAvailableDrivers from '@salesforce/apex/SchedulingPageController.getAvailableDrivers';
import scheduleTicket      from '@salesforce/apex/SchedulingPageController.scheduleTicket';
import unscheduleTicket    from '@salesforce/apex/SchedulingPageController.unscheduleTicket';
import submitTickets       from '@salesforce/apex/SchedulingPageController.submitTickets';

// ─── Helpers ────────────────────────────────────────────────────────────────

/** Returns yyyy-MM-dd string for today. */
function todayStr() {
    return new Date().toISOString().split('T')[0];
}

/** Adds `days` to a yyyy-MM-dd string, returns a new yyyy-MM-dd string. */
function shiftDate(dateStr, days) {
    const d = new Date(dateStr + 'T00:00:00');
    d.setDate(d.getDate() + days);
    return d.toISOString().split('T')[0];
}

/** Generates an array of yyyy-MM-dd strings starting from `startStr` for `count` days. */
function dateRange(startStr, count) {
    const result = [];
    for (let i = 0; i < count; i++) {
        result.push(shiftDate(startStr, i));
    }
    return result;
}

/** Pretty-print a yyyy-MM-dd string → "Mon Apr 07" */
function prettyDate(dateStr) {
    const d = new Date(dateStr + 'T00:00:00');
    return d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: '2-digit' });
}

/** Day-of-week name for a yyyy-MM-dd string. */
function dayName(dateStr) {
    const d = new Date(dateStr + 'T00:00:00');
    return d.toLocaleDateString('en-US', { weekday: 'long' });
}

// ─── Ticket card CSS class by status ─────────────────────────────────────────
function ticketCardClass(status) {
    const base = 'ticket-card scheduled-ticket';
    if (status === 'Complete')  return base + ' ticket-complete';
    if (status === 'Submitted') return base + ' ticket-submitted';
    return base;
}

// ─────────────────────────────────────────────────────────────────────────────

export default class SchedulePage extends LightningElement {

    // ── State ─────────────────────────────────────────────────────────────

    @track selectedDate      = todayStr();
    @track calendarView      = 'week';   // 'day' | 'week' | 'month'

    // Data
    @track activeTickets     = [];
    @track scheduledTickets  = [];
    @track routes            = [];   // Route_Info__c records
    @track drivers           = [];   // Contact records

    // Active route slots in the schedule (built from routes + scheduled tickets)
    @track scheduleRouteSlots = [];

    // Loaders
    @track isLoadingTickets  = false;
    @track isLoadingSchedule = false;
    @track isLoadingRoutes   = false;
    @track isLoadingDrivers  = false;

    // Filters
    @track filterTicketNumber = '';
    @track filterJobName      = '';
    @track filterRoute        = '';
    @track filterRouteName    = '';
    @track filterDriverName   = '';

    // Drag state
    _dragData = {};   // { type, id, name, ... }

    // Modal
    @track showScheduleModal  = false;
    @track isModalSaving      = false;
    @track modalTicketId      = null;
    @track modalTicketName    = '';
    @track modalJobName       = '';   // holds FX5__Job__c value
    @track modalTicketDate    = '';
    @track modalScheduleDate  = '';
    @track modalRouteId       = null; // Route_Info__c Id
    @track modalDriverId      = null; // Assigned_To__c (Contact Id)

    // Toast
    @track showToast    = false;
    @track toastMessage = '';
    @track toastVariant = 'success';

    // ── Lifecycle ─────────────────────────────────────────────────────────

    connectedCallback() {
        this.loadAll();
    }

    // ── Data Loading ──────────────────────────────────────────────────────

    get dateRangeForApex() {
        const days = this.calendarView === 'day'   ? 1
                   : this.calendarView === 'week'  ? 7
                   : 31;
        const start = this.selectedDate;
        const end   = shiftDate(start, days - 1);
        return { start, end };
    }

    loadAll() {
        this.loadRoutes();
        this.loadDrivers();
        this.loadTickets();
    }

    loadRoutes() {
        this.isLoadingRoutes = true;
        // Returns Route_Info__c records (Id, Name, Route_Info__c, Day_of_Week__c,
        //   Description__c, Assigned_Driver__c, Assigned_Driver__r.Name)
        getRoutes()
            .then(data => { this.routes = data || []; })
            .catch(err => { this.showError('Error loading routes', err); })
            .finally(() => { this.isLoadingRoutes = false; });
    }

    loadDrivers() {
        this.isLoadingDrivers = true;
        // Returns Contacts where FX5__Available_for_Field_Work__c = true
        //   and FX5__Office__r.Name = 'WM Liquid Waste Management - GMA'
        getAvailableDrivers()
            .then(data => { this.drivers = data || []; })
            .catch(err => { this.showError('Error loading drivers', err); })
            .finally(() => { this.isLoadingDrivers = false; });
    }

    loadTickets() {
        const { start, end } = this.dateRangeForApex;
        this.isLoadingTickets  = true;
        this.isLoadingSchedule = true;

        Promise.all([
            // getActiveTickets returns: Id, Name, FX5__Job__c, FX5__Ticket_Date__c,
            //   Route_Info__c, Route_Info__r.Name, Assigned_To__c, Assigned_To__r.Name
            getActiveTickets({ startDate: start, endDate: end }),

            // getScheduledTickets returns: Id, Name, FX5__Job__c,
            //   Route_Info__c, Route_Info__r.Name, Assigned_To__c, Assigned_To__r.Name,
            //   FX5__Status__c
            getScheduledTickets({ startDate: start, endDate: end })
        ])
        .then(([active, scheduled]) => {
             console.log('Promise occure');
            this.activeTickets    = (active    || []).map(t => this.enrichTicket(t));
            this.scheduledTickets = (scheduled || []).map(t => this.enrichTicket(t));
            this.buildCalendarDays();
        })
        .catch(err => { 
            console.log('Error occure'+err);
            this.showError('Error loading tickets', err); 
            })
        .finally(() => {
            this.isLoadingTickets  = false;
            this.isLoadingSchedule = false;
        });
    }

    enrichTicket(ticket) {
        return {
            ...ticket,
            // FX5__Ticket_Date__c: date field on ticket
            formattedDate : ticket.FX5__Ticket_Date__c
                ? prettyDate(ticket.FX5__Ticket_Date__c) : '',
            // FX5__Status__c: only present on scheduledTickets (not activeTickets)
            cardClass     : ticketCardClass(ticket.FX5__Status__c),
            isComplete    : ticket.FX5__Status__c === 'Complete'
        };
    }

    // ── Calendar Construction ─────────────────────────────────────────────

    @track calendarDays = [];

    /**
     * Builds the calendar day / Route_Info__c slot / ticket grid
     * shown in the Schedule panel.
     */
    buildCalendarDays() {
        const days      = this.calendarView === 'day'   ? 1
                        : this.calendarView === 'week'  ? 7
                        : 31;
        const dates     = dateRange(this.selectedDate, days);
        const todayStr_ = todayStr();

        this.calendarDays = dates.map(dateStr => {
            // Group scheduled tickets by Route_Info__c per calendar day
            const routeMap = {};
            this.scheduledTickets
                // NOTE: getScheduledTickets does not SELECT FX5__Ticket_Date__c;
                // grouping by date will only work if the field is returned.
                // Keeping reference here for forward-compatibility.
                .filter(t => t.FX5__Ticket_Date__c === dateStr)
                .forEach(t => {
                    // Route_Info__c: lookup Id on FX5__Ticket__c
                    const rid = t.Route_Info__c || 'unrouted';
                    if (!routeMap[rid]) {
                        routeMap[rid] = {
                            routeId   : rid,
                            // Route_Info__r.Name: related Route name
                            routeName : t.Route_Info__r ? t.Route_Info__r.Name : 'No Route',
                            // Assigned_To__r.Name: related Contact (driver) name
                            driverName: t.Assigned_To__r ? t.Assigned_To__r.Name : '',
                            tickets   : []
                        };
                    }
                    routeMap[rid].tickets.push(t);
                });

            const routeSlots = Object.values(routeMap).map(slot => ({
                ...slot,
                hasTickets: slot.tickets.length > 0
            }));

            return {
                dateStr,
                dayName     : dayName(dateStr),
                displayDate : prettyDate(dateStr),
                isToday     : dateStr === todayStr_,
                headerClass : dateStr === todayStr_ ? 'day-header today' : 'day-header',
                routeSlots,
                hasRoutes   : routeSlots.length > 0
            };
        });
    }

    // ── Computed Properties ───────────────────────────────────────────────

    get calendarLabel() {
        if (this.calendarView === 'day') return prettyDate(this.selectedDate);
        if (this.calendarView === 'week') {
            const end = shiftDate(this.selectedDate, 6);
            return `${prettyDate(this.selectedDate)} – ${prettyDate(end)}`;
        }
        const d = new Date(this.selectedDate + 'T00:00:00');
        return d.toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
    }

    get filteredActiveTickets() {
        return this.activeTickets.filter(t => {
            const num   = this.filterTicketNumber.toLowerCase();
            const job   = this.filterJobName.toLowerCase();
            const route = this.filterRoute.toLowerCase();

            const matchNum   = !num   || (t.Name            || '').toLowerCase().includes(num);
            // FX5__Job__c: Job lookup — filter on the Id string representation
            const matchJob   = !job   || (t.FX5__Job__c     || '').toLowerCase().includes(job);
            // Route_Info__r.Name: related Route name for filtering
            const matchRoute = !route || (t.Route_Info__r
                ? t.Route_Info__r.Name.toLowerCase().includes(route) : false);

            return matchNum && matchJob && matchRoute;
        });
    }

    get filteredRoutes() {
        if (!this.filterRouteName) {
            return this.routes;
        }
        const filter = this.filterRouteName.toLowerCase();
        return this.routes.filter(r => 
            (r.Name || '').toLowerCase().includes(filter)
        );
    }

    get filteredDrivers() {
        if (!this.filterDriverName) {
            return this.drivers;
        }
        const filter = this.filterDriverName.toLowerCase();
        return this.drivers.filter(d => 
            (d.Name || '').toLowerCase().includes(filter)
        );
    }

    get hasActiveTickets()     { return this.filteredActiveTickets.length > 0; }
    get activeTicketCount()    { return String(this.filteredActiveTickets.length); }
    get hasRoutes()            { return this.routes.length > 0; }
    get hasDrivers()           { return this.drivers.length > 0; }
    get hasFilteredRoutes()    { return this.filteredRoutes.length > 0; }
    get hasFilteredDrivers()   { return this.filteredDrivers.length > 0; }
    // FX5__Status__c available on scheduledTickets
    get noScheduledTickets()   { return this.scheduledTickets.length === 0; }

    get dayVariant()   { return this.calendarView === 'day'   ? 'brand' : 'neutral'; }
    get weekVariant()  { return this.calendarView === 'week'  ? 'brand' : 'neutral'; }
    get monthVariant() { return this.calendarView === 'month' ? 'brand' : 'neutral'; }

    get toastClass() {
        return `inline-toast ${this.toastVariant === 'success' ? 'toast-success' : 'toast-error'}`;
    }
    get toastIcon() {
        return this.toastVariant === 'success' ? 'utility:success' : 'utility:error';
    }

    // ── Toolbar / Filters ─────────────────────────────────────────────────

    handleDateChange(evt)   { this.selectedDate = evt.target.value; this.loadTickets(); }
    
    handlePrevDay() { 
        this.selectedDate = shiftDate(this.selectedDate, -1); 
        this.loadTickets(); 
    }
    
    handleNextDay() { 
        this.selectedDate = shiftDate(this.selectedDate, 1); 
        this.loadTickets(); 
    }
    
    handleTodayClick() { 
        this.selectedDate = todayStr(); 
        this.loadTickets(); 
    }

    handleViewDay()         { this.calendarView = 'day';   this.loadTickets(); }
    handleViewWeek()        { this.calendarView = 'week';  this.loadTickets(); }
    handleViewMonth()       { this.calendarView = 'month'; this.loadTickets(); }

    handleScrollLeft() {
        const scheduleBody = this.template.querySelector('.schedule-body');
        if (scheduleBody) {
            scheduleBody.scrollBy({ left: -150, behavior: 'smooth' });
        }
    }

    handleScrollRight() {
        const scheduleBody = this.template.querySelector('.schedule-body');
        if (scheduleBody) {
            scheduleBody.scrollBy({ left: 150, behavior: 'smooth' });
        }
    }

    handleFilterTicketNumber(evt) { this.filterTicketNumber = evt.target.value; }
    handleFilterJobName(evt)      { this.filterJobName      = evt.target.value; }
    handleFilterRoute(evt)        { this.filterRoute        = evt.target.value; }
    handleFilterRouteName(evt)    { this.filterRouteName    = evt.target.value; }
    handleFilterDriverName(evt)   { this.filterDriverName   = evt.target.value; }
    handleClearFilters() {
        this.filterTicketNumber = '';
        this.filterJobName      = '';
        this.filterRoute        = '';
        this.filterRouteName    = '';
        this.filterDriverName   = '';
    }

    // ── Drag & Drop ───────────────────────────────────────────────────────

    handleTicketDragStart(evt) {
        const el = evt.currentTarget;
        this._dragData = {
            type : el.dataset.type,   // 'ticket' | 'scheduled-ticket'
            id   : el.dataset.id
        };
        evt.dataTransfer.effectAllowed = 'move';
    }

    handleRouteDragStart(evt) {
        const el = evt.currentTarget;
        this._dragData = {
            type : 'route',
            id   : el.dataset.id   // Route_Info__c Id
        };
        evt.dataTransfer.effectAllowed = 'copy';
    }

    handleDriverDragStart(evt) {
        const el = evt.currentTarget;
        this._dragData = {
            type : 'driver',
            id   : el.dataset.id,  // Contact Id
            name : el.dataset.name
        };
        evt.dataTransfer.effectAllowed = 'copy';
    }

    allowDrop(evt)       { evt.preventDefault(); }
    handleDragEnter(evt) { 
        evt.preventDefault();
        evt.currentTarget.classList.add('drag-over'); 
    }
    handleDragLeave(evt) { 
        evt.preventDefault();
        // Only remove if actually leaving the element
        const rect = evt.currentTarget.getBoundingClientRect();
        if (evt.clientX < rect.left || evt.clientX >= rect.right ||
            evt.clientY < rect.top || evt.clientY >= rect.bottom) {
            evt.currentTarget.classList.remove('drag-over');
        }
    }

    /**
     * Drop onto a calendar date (not a specific route slot).
     * Opens modal to select route and driver.
     */
    handleDropToDate(evt) {
        evt.preventDefault();
        evt.stopPropagation();
        evt.currentTarget.classList.remove('drag-over');

        // Only handle if dropped directly on calendar-day, not on child route-slot
        if (!evt.currentTarget.classList.contains('calendar-day')) {
            return;
        }

        const dateStr = evt.currentTarget.dataset.date;

        if (this._dragData.type === 'ticket' || this._dragData.type === 'scheduled-ticket') {
            const allTickets = [...this.activeTickets, ...this.scheduledTickets];
            const ticket     = allTickets.find(t => t.Id === this._dragData.id);
            if (!ticket) return;

            // Check if ticket is complete
            if (ticket.FX5__Status__c === 'Complete') {
                this.showNotification('Ticket is Complete and cannot be rescheduled.', 'error');
                return;
            }

            // Open modal with just the date, no pre-selected route
            this.openScheduleModal(ticket, null, dateStr);
        }
    }

    /**
     * Drop onto a route-slot in the Schedule panel.
     * Accepts tickets (opens modal) and drivers (assigns to route slot).
     */
    handleDropToSchedule(evt) {
        evt.preventDefault();
        evt.currentTarget.classList.remove('drag-over');

        // data-route-id = Route_Info__c Id; data-date = yyyy-MM-dd
        const routeId = evt.currentTarget.dataset.routeId;
        const dateStr = evt.currentTarget.dataset.date;

        if (this._dragData.type === 'ticket' || this._dragData.type === 'scheduled-ticket') {
            const allTickets = [...this.activeTickets, ...this.scheduledTickets];
            const ticket     = allTickets.find(t => t.Id === this._dragData.id);
            if (!ticket) return;

            // FX5__Status__c: only populated on scheduledTickets
            if (ticket.FX5__Status__c === 'Complete') {
                this.showNotification('Ticket is Complete and cannot be rescheduled.', 'error');
                return;
            }

            this.openScheduleModal(ticket, routeId, dateStr);

        } else if (this._dragData.type === 'driver') {
            // Assign Contact (Assigned_To__c) to all tickets in this Route_Info__c slot
            this.assignDriverToSlot(routeId, dateStr, this._dragData.id, this._dragData.name);
        }
    }

    /**
     * Drop onto the Active Tickets panel → unschedule
     * (clears Route_Info__c and Assigned_To__c).
     */
    handleDropToUnschedule(evt) {
        evt.preventDefault();
        if (this._dragData.type !== 'scheduled-ticket') return;

        const ticketId = this._dragData.id;
        const ticket   = this.scheduledTickets.find(t => t.Id === ticketId);
        // FX5__Status__c: available on scheduledTickets
        if (!ticket || ticket.FX5__Status__c === 'Complete') return;

        this.isLoadingSchedule = true;
        unscheduleTicket({ ticketId })
            .then(() => {
                this.showNotification('Ticket unscheduled.', 'success');
                this.loadTickets();
            })
            .catch(err => { this.showError('Error unscheduling ticket', err); })
            .finally(() => { this.isLoadingSchedule = false; });
    }

    // ── Schedule Modal ────────────────────────────────────────────────────

    openScheduleModal(ticket, routeId, dateStr) {
        this.modalTicketId     = ticket.Id;
        this.modalTicketName   = ticket.Name;
        // FX5__Job__r.Name: Job name for display
        this.modalJobName      = ticket.FX5__Job__r ? ticket.FX5__Job__r.Name : (ticket.FX5__Job__c || '');
        this.modalTicketDate   = ticket.formattedDate;
        this.modalScheduleDate = dateStr || ticket.FX5__Ticket_Date__c || this.selectedDate;
        // Route_Info__c: lookup Id for the Route_Info__c object
        this.modalRouteId      = routeId || ticket.Route_Info__c || null;
        // Assigned_To__c: Contact Id (driver)
        this.modalDriverId     = ticket.Assigned_To__c || null;
        this.showScheduleModal = true;
    }

    handleCloseModal()  { this.showScheduleModal = false; }
    preventDefault(evt) { evt.preventDefault(); }

    // modalRouteId  = Route_Info__c Id on FX5__Ticket__c
    handleModalRouteChange(evt)  { 
        const value = evt.detail.value;
        // Handle if value is an array (some lookup fields return arrays)
        this.modalRouteId = Array.isArray(value) ? (value[0] || null) : value;
        console.log('Route changed to:', this.modalRouteId);
    }
    // modalDriverId = Assigned_To__c (Contact Id) on FX5__Ticket__c
    handleModalDriverChange(evt) { 
        const value = evt.detail.value;
        // Handle if value is an array (some lookup fields return arrays)
        this.modalDriverId = Array.isArray(value) ? (value[0] || null) : value;
        console.log('Driver changed to:', this.modalDriverId);
    }
    handleModalDateChange(evt)   { this.modalScheduleDate = evt.target.value; }

    handleConfirmSchedule() {
        if (!this.modalRouteId) {
            this.showNotification('Please select a Route before scheduling.', 'error');
            return;
        }

        // Validate that we have a valid Route ID (18-character Salesforce ID)
        if (typeof this.modalRouteId !== 'string' || this.modalRouteId.length < 15) {
            this.showNotification('Invalid Route selected. Please try again.', 'error');
            return;
        }

        this.isModalSaving = true;

        console.log('Scheduling ticket with:', {
            ticketId: this.modalTicketId,
            routeId: this.modalRouteId,
            driverId: this.modalDriverId,
            ticketDate: this.modalScheduleDate
        });

        scheduleTicket({
            ticketId   : this.modalTicketId,
            routeId    : this.modalRouteId,    // → Route_Info__c
            driverId   : this.modalDriverId || null,   // → Assigned_To__c
            ticketDate : this.modalScheduleDate
        })
        .then(() => {
            this.showScheduleModal = false;
            this.showNotification('Ticket scheduled successfully!', 'success');
            this.loadTickets();
        })
        .catch(err => { 
            console.error('Schedule ticket error:', err);
            this.showError('Error scheduling ticket', err); 
        })
        .finally(() => { this.isModalSaving = false; });
    }

    // ── Driver assignment to Route_Info__c slot ───────────────────────────

    assignDriverToSlot(routeId, dateStr, driverId, driverName) {
        // Find all scheduled tickets on this Route_Info__c + date
        const ticketsToUpdate = this.scheduledTickets.filter(
            // Route_Info__c and FX5__Ticket_Date__c on FX5__Ticket__c
            t => t.Route_Info__c === routeId && t.FX5__Ticket_Date__c === dateStr
        );

        if (ticketsToUpdate.length === 0) {
            this.showNotification(`Driver "${driverName}" ready for this route.`, 'success');
            return;
        }

        const updateCalls = ticketsToUpdate.map(t =>
            scheduleTicket({
                ticketId   : t.Id,
                routeId    : t.Route_Info__c,     // Route_Info__c
                driverId   : driverId,             // Assigned_To__c (Contact Id)
                ticketDate : t.FX5__Ticket_Date__c
            })
        );

        Promise.all(updateCalls)
            .then(() => {
                this.showNotification(`Driver "${driverName}" assigned to route.`, 'success');
                this.loadTickets();
            })
            .catch(err => { this.showError('Error assigning driver', err); });
    }

    // ── Submit All ────────────────────────────────────────────────────────

    handleSubmitAll() {
        // FX5__Status__c: available on scheduledTickets
        const ids = this.scheduledTickets
            .filter(t => t.FX5__Status__c === 'Scheduled')
            .map(t => t.Id);

        if (ids.length === 0) {
            this.showNotification('No tickets to submit.', 'error');
            return;
        }

        submitTickets({ ticketIds: ids })
            .then(() => {
                this.showNotification(`${ids.length} ticket(s) submitted to drivers!`, 'success');
                this.loadTickets();
            })
            .catch(err => { this.showError('Error submitting tickets', err); });
    }

    // ── Notifications ─────────────────────────────────────────────────────

    showNotification(message, variant) {
        try {
            this.dispatchEvent(new ShowToastEvent({ title: '', message, variant }));
        } catch (_) { /* not on platform */ }

        this.toastMessage = message;
        this.toastVariant = variant;
        this.showToast    = true;
        // eslint-disable-next-line @lwc/lwc/no-async-operation
        setTimeout(() => { this.showToast = false; }, 4000);
    }

    showError(title, err) {
        const msg = err && err.body && err.body.message ? err.body.message : JSON.stringify(err);
        console.error(title, msg);
        this.showNotification(`${title}: ${msg}`, 'error');
    }

    closeToast() { this.showToast = false; }
}