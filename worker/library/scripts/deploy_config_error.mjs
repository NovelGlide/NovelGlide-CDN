// What the deploy environment is missing or has wrong.
export class DeployConfigError extends Error {
    constructor(message) {
        super(message);
        this.name = 'DeployConfigError';
    }
}
