import i18next from 'i18next';

const Events = {
    InstallPackage: 1,
    NavigateDirectory: 2,
    Error: 3,
    InstallationStatus: 4,
    DeleteConfiguration: 5,
    ConnectToTV: 6,
    InstallFile: 7
};

class Client {
    constructor(context) {
        this.context = context;
        this.socket = new WebSocket('ws://localhost:8091');
        this.socket.onopen = this.onOpen.bind(this);
        this.socket.onmessage = this.onMessage.bind(this);
        this.socket.onerror = () => location.reload();
        // TBINSTALLER-1: remember the last install request so it can resume after Samsung sign-in.
        this.pendingInstall = null;
    }

    onOpen() {
    }

    onMessage(event) {
        const data = JSON.parse(event.data);
        const { type, payload } = data;

        switch (type) {
            case Events.InstallPackage: {
                // Handle package installation statuses
                const requiresResigning = payload.response === 2;
                if (requiresResigning) {
                    // Keep pendingInstall: it is re-sent once the certificate exists (response 1).
                    this.context.dispatch({
                        type: 'SET_QR_CODE',
                        payload: true
                    });
                } else if (payload.response === 1) {
                    this.context.dispatch({ type: 'SET_QR_CODE', payload: false });
                    // Mac app: close the Samsung sign-in window now that the certificate is saved.
                    if (window.tbiDesktop) window.tbiDesktop.signInDone();
                    const retry = this.pendingInstall;
                    this.pendingInstall = null;
                    // Small delay so the device profile push to the TV lands first.
                    if (retry) setTimeout(() => this.send(retry), 1500);
                } else if (payload.response === 0) {
                    this.pendingInstall = null;
                    const installFailedLine = String(payload.result || '').split('\n').find(line => line.includes('install failed'));
                    if (installFailedLine) {
                        this.context.dispatch({
                            type: 'SET_ERROR',
                            payload: {
                                message: i18next.t('installStatus.installFailed', { line: installFailedLine }),
                                disappear: false
                            }
                        });

                        if (installFailedLine.includes('Check certificate error')) {
                            this.send({
                                type: Events.DeleteConfiguration
                            });
                        }
                    }
                } else {
                    this.context.dispatch({
                        type: 'SET_QR_CODE',
                        payload: false
                    });
                }
                break;
            }

            case Events.NavigateDirectory: {
                // Handle directory navigation
                this.context.dispatch({
                    type: 'SET_DIRECTORY',
                    payload: payload
                });
                break;
            }

            case Events.Error: {
                // TBINSTALLER-1: an error ends the current step; drop the spinner.
                this.context.dispatch({ type: 'SET_STATE', payload: null });
                // Handle errors
                this.context.dispatch({
                    type: 'SET_ERROR',
                    payload: {
                        message: i18next.t(payload),
                        disappear: false
                    }
                });
                break;
            }

            case Events.InstallationStatus: {
                // Handle installation status updates
                this.context.dispatch({
                    type: 'SET_STATE',
                    payload: payload
                });
                break;
            }

            case Events.ConnectToTV: {
                // Handle connection to the TV
                this.context.dispatch({
                    type: 'SET_CONNECTED_TO_TV',
                    payload: payload.success
                });
                
                if (!payload.success) {
                    this.context.dispatch({
                        type: 'SET_ERROR',
                        payload: {
                            message: payload.error || 'Lost the connection to the TV. Connect again.',
                            disappear: false
                        }
                    });
                }
                break;
            }
        }
    }

    send(data) {
        if (data.type === Events.InstallPackage || data.type === Events.InstallFile) this.pendingInstall = data;
        this.socket.send(JSON.stringify(data));
    }
}

export { Events };
export default Client;